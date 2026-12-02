"""Sign-in, sessions, cross-site protection, isolation and account deletion."""

import base64
import hashlib
import hmac
import json
import logging
import re
import time
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlsplit

import httpx2
import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from fastapi.testclient import TestClient
from sqlalchemy import func, select, update

from roomfit.api.auth_routes import safe_return_path
from roomfit.api.security import RedactAuthQuery
from roomfit.config import Settings, production_problems
from roomfit.db.models import (
    CatalogFavourite,
    Identity,
    Project,
    Proposal,
    SceneRevision,
    User,
    UserSession,
)
from roomfit.main import create_app
from roomfit.oidc import OIDCClient
from tests.api.conftest import ORIGIN, create, desk, scene
from tests.api.fake_provider import (
    CLIENT_ID,
    CLIENT_SECRET,
    ISSUER,
    FakeProvider,
    new_key,
)

SESSION = "roomfit_session"
LOGIN_COOKIE = "roomfit_login"
MakeClient = Callable[..., TestClient]


@pytest.fixture
def provider() -> FakeProvider:
    return FakeProvider()


@pytest.fixture
def browser(make_client: MakeClient, provider: FakeProvider) -> Callable[[], TestClient]:
    """A signed-out browser talking to a real app and the fake provider."""

    def build(**overrides: object) -> TestClient:
        client = make_client(
            oidc_issuer=ISSUER,
            oidc_client_id=CLIENT_ID,
            oidc_client_secret=CLIENT_SECRET,
            **overrides,
        )
        client.app.state.oidc = OIDCClient(  # type: ignore[attr-defined]
            ISSUER,
            CLIENT_ID,
            CLIENT_SECRET,
            httpx2.Client(transport=httpx2.MockTransport(provider.handle)),
        )
        client.follow_redirects = False
        return client

    return build


def start_login(client: TestClient, return_to: str | None = None) -> dict[str, str]:
    response = client.get("/api/auth/login", params={"return_to": return_to} if return_to else {})
    assert response.status_code == 302, response.text
    url = urlsplit(response.headers["location"])
    assert f"{url.scheme}://{url.netloc}{url.path}" == f"{ISSUER}/authorize"
    return {k: v[0] for k, v in parse_qs(url.query).items()}


def finish_login(
    client: TestClient,
    provider: FakeProvider,
    sent: dict[str, str],
    subject: str = "subject-ana",
    email: str | None = "ana@example.test",
    state: str | None = None,
) -> httpx2.Response:
    code = provider.issue_code(
        subject, email, sent["nonce"], sent["code_challenge"], sent["redirect_uri"]
    )
    return client.get("/api/auth/callback", params={"code": code, "state": state or sent["state"]})


def sign_in(client: TestClient, provider: FakeProvider, **who: str) -> httpx2.Response:
    response = finish_login(client, provider, start_login(client), **who)
    assert response.headers["location"] == f"{ORIGIN}/", response.headers["location"]
    return response


def count(client: TestClient, model: type) -> int:
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        return db.scalar(select(func.count()).select_from(model)) or 0


def assert_rejected(client: TestClient, response: httpx2.Response, outcome: str = "failed") -> None:
    assert response.status_code == 303
    assert response.headers["location"] == f"{ORIGIN}/?signin={outcome}"
    assert SESSION not in client.cookies
    assert client.get("/api/auth/me").status_code == 401


# ---------------------------------------------------------------- the happy path


def test_sign_in_creates_a_protected_session(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    client = browser()

    sent = start_login(client)
    assert sent["response_type"] == "code"
    assert sent["scope"] == "openid email"
    assert sent["code_challenge_method"] == "S256"
    assert sent["redirect_uri"] == f"{ORIGIN}/api/auth/callback"
    assert len({sent["state"], sent["nonce"], sent["code_challenge"]}) == 3
    response = finish_login(client, provider, sent)

    assert response.status_code == 303
    cookie = next(
        c for c in response.headers.get_list("set-cookie") if c.startswith(f"{SESSION}=")
    ).lower()
    assert "httponly" in cookie and "samesite=lax" in cookie and "path=/" in cookie
    assert "domain" not in cookie
    me = client.get("/api/auth/me").json()
    # Nothing more about the account than these three.
    assert set(me) == {"id", "email", "is_admin"}
    assert (me["email"], me["is_admin"]) == ("ana@example.test", False)
    assert client.get("/api/auth/me").headers["cache-control"] == "no-store"


def test_only_a_hash_of_the_session_token_is_stored(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    client = browser()
    sign_in(client, provider, subject=str(uuid.uuid4()))
    token = client.cookies[SESSION]

    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        stored = set(db.scalars(select(UserSession.token_hash)))

    assert hashlib.sha256(token.encode()).hexdigest() in stored
    assert token not in stored


def test_https_sites_get_secure_host_cookies(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    client = browser(public_url="https://testserver")
    client.base_url = httpx2.URL("https://testserver")
    client.headers["origin"] = "https://testserver"

    response = finish_login(client, provider, start_login(client), subject="secure-user")

    cookie = next(
        c for c in response.headers.get_list("set-cookie") if c.startswith("__Host-")
    ).lower()
    assert "secure" in cookie and "httponly" in cookie
    assert client.get("/api/auth/me").status_code == 200


def test_the_same_identity_returns_to_the_same_rooms(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    subject = str(uuid.uuid4())
    first, second = browser(), browser()
    sign_in(first, provider, subject=subject, email="old@example.test")
    room = create(first)

    sign_in(second, provider, subject=subject, email="new@example.test")

    assert [p["id"] for p in second.get("/api/v1/projects").json()] == [room["id"]]
    assert second.get("/api/auth/me").json()["email"] == "new@example.test"


def test_a_shared_email_never_merges_accounts(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    owner, imposter = browser(), browser()
    sign_in(owner, provider, subject=str(uuid.uuid4()), email="same@example.test")
    create(owner)

    sign_in(imposter, provider, subject=str(uuid.uuid4()), email="same@example.test")

    assert imposter.get("/api/v1/projects").json() == []


def test_signing_in_again_replaces_the_old_session(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    client = browser()
    sign_in(client, provider, subject="rotate")
    old = client.cookies[SESSION]

    sign_in(client, provider, subject="rotate")

    assert client.cookies[SESSION] != old
    replay = browser()
    replay.cookies.set(SESSION, old)
    assert replay.get("/api/auth/me").status_code == 401


# ---------------------------------------------------------------- attacks on sign-in


def test_wrong_state_is_rejected_before_the_code_is_used(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    client = browser()
    sent = start_login(client)

    assert_rejected(client, finish_login(client, provider, sent, state="attacker-state"))
    assert provider.token_requests == 0


def test_a_callback_in_another_browser_is_rejected(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    """Login CSRF: an attacker's callback link must not sign the victim in."""
    attacker, victim = browser(), browser()
    sent = start_login(attacker)

    assert_rejected(victim, finish_login(victim, provider, sent, subject="attacker"))


def test_a_callback_cannot_be_replayed(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    client = browser()
    sent = start_login(client)
    first = finish_login(client, provider, sent, subject="replay")
    url = str(first.request.url)
    client.cookies.clear()

    assert_rejected(client, client.get(url))


@pytest.mark.parametrize("cookie", ["", "not-base64!!", base64.urlsafe_b64encode(b"[1]").decode()])
def test_a_tampered_login_cookie_is_rejected(
    browser: Callable[..., TestClient], cookie: str
) -> None:
    client = browser()
    client.cookies.set(LOGIN_COOKIE, cookie)

    assert_rejected(client, client.get("/api/auth/callback?code=x&state=y"))


def test_a_provider_error_signs_nobody_in(browser: Callable[..., TestClient]) -> None:
    client = browser()
    sent = start_login(client)

    response = client.get(
        "/api/auth/callback", params={"error": "access_denied", "state": sent["state"]}
    )

    assert_rejected(client, response)


def test_a_stolen_code_is_useless_without_the_verifier(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    victim, thief = browser(), browser()
    victims = start_login(victim)
    code = provider.issue_code(
        "victim", None, victims["nonce"], victims["code_challenge"], victims["redirect_uri"]
    )
    thiefs = start_login(thief)

    response = thief.get("/api/auth/callback", params={"code": code, "state": thiefs["state"]})

    assert_rejected(thief, response)


def _hs256_with_public_key(provider: FakeProvider) -> Callable[[dict], str]:
    """The classic algorithm-confusion forgery."""
    pem = provider.key.public_key().public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
    )

    def forge(claims: dict) -> str:
        def part(value: dict) -> str:
            return base64.urlsafe_b64encode(json.dumps(value).encode()).rstrip(b"=").decode()

        signed = f"{part({'alg': 'HS256', 'kid': provider.key_id})}.{part(claims)}"
        mac = hmac.new(pem, signed.encode(), hashlib.sha256).digest()
        return f"{signed}.{base64.urlsafe_b64encode(mac).rstrip(b'=').decode()}"

    return forge


def _unsigned(claims: dict) -> str:
    return jwt.encode(claims, None, algorithm="none", headers={"kid": "key-1"})


def _signed_by_a_stranger(key_id: str) -> Callable[[FakeProvider], None]:
    stranger = new_key()

    def tamper(provider: FakeProvider) -> None:
        provider.forge = lambda claims: jwt.encode(
            claims, stranger, algorithm="RS256", headers={"kid": key_id}
        )

    return tamper


TAMPERING: dict[str, Callable[[FakeProvider], None]] = {
    "wrong signature": _signed_by_a_stranger("key-1"),
    "unknown key id": _signed_by_a_stranger("other"),
    "unsigned": lambda p: setattr(p, "forge", _unsigned),
    "HS256 signed with the public key": lambda p: setattr(p, "forge", _hs256_with_public_key(p)),
    "not a token": lambda p: setattr(p, "forge", lambda c: "garbage"),
    "wrong issuer": lambda p: p.claim_overrides.update(iss="https://evil.test"),
    "wrong audience": lambda p: p.claim_overrides.update(aud="another-app"),
    "extra audience without azp": lambda p: p.claim_overrides.update(aud=[CLIENT_ID, "another"]),
    "expired": lambda p: p.claim_overrides.update(exp=int(time.time()) - 600),
    "issued in the future": lambda p: p.claim_overrides.update(iat=int(time.time()) + 600),
    "wrong nonce": lambda p: p.claim_overrides.update(nonce="from-another-attempt"),
    "no nonce": lambda p: setattr(p, "drop_claims", ("nonce",)),
    "no expiry": lambda p: setattr(p, "drop_claims", ("exp",)),
    "no subject": lambda p: setattr(p, "drop_claims", ("sub",)),
    "empty subject": lambda p: p.claim_overrides.update(sub=""),
}


@pytest.mark.parametrize("name", TAMPERING)
def test_forged_or_invalid_tokens_are_rejected(
    browser: Callable[..., TestClient], provider: FakeProvider, name: str
) -> None:
    client = browser()
    TAMPERING[name](provider)
    before = count(client, User)

    assert_rejected(client, finish_login(client, provider, start_login(client)))
    assert provider.token_requests == 1, "the token itself must be what was rejected"
    assert count(client, User) == before


def test_several_audiences_are_fine_when_azp_names_us(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    provider.claim_overrides.update(aud=[CLIENT_ID, "another"], azp=CLIENT_ID)
    sign_in(browser(), provider, subject="multi-aud")


def test_a_provider_with_another_issuer_name_is_refused(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    provider.discovery_issuer = "https://evil.test"

    response = browser().get("/api/auth/login")

    assert response.headers["location"] == f"{ORIGIN}/?signin=unavailable"


def test_a_provider_outage_is_reported_without_a_session(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    client = browser()
    sent = start_login(client)
    provider.down = True

    assert_rejected(client, finish_login(client, provider, sent), "unavailable")


def test_rotated_provider_keys_are_picked_up(
    browser: Callable[..., TestClient], provider: FakeProvider, monkeypatch: pytest.MonkeyPatch
) -> None:
    client = browser()
    sign_in(client, provider, subject="before-rotation")
    provider.key, provider.key_id = new_key(), "key-2"
    monkeypatch.setattr("roomfit.oidc.KEY_REFRESH_SECONDS", 0)

    sign_in(client, provider, subject="after-rotation")


@pytest.mark.parametrize(
    ("requested", "allowed"),
    [
        ("/studio/abc?x=1", "/studio/abc?x=1"),
        ("/account", "/account"),
        (None, "/"),
        ("", "/"),
        ("studio", "/"),
        ("https://evil.test/", "/"),
        ("//evil.test", "/"),
        ("/\\evil.test", "/"),
        ("/\t/evil.test", "/"),
        ("/ /evil.test", "/"),
        ("/\r\nSet-Cookie: x=1", "/"),
        ("javascript:alert(1)", "/"),
        ("/" + "a" * 600, "/"),
    ],
)
def test_return_paths_cannot_leave_the_site(requested: str | None, allowed: str) -> None:
    assert safe_return_path(requested) == allowed


def test_sign_in_returns_to_the_requested_page(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    client = browser()
    sent = start_login(client, "/studio/123")

    response = finish_login(client, provider, sent, subject="return")

    assert response.headers["location"] == f"{ORIGIN}/studio/123"


# ---------------------------------------------------------------- sessions


def age_sessions(client: TestClient, **fields: timedelta) -> None:
    now = datetime.now(UTC)
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        db.execute(update(UserSession).values({k: now - v for k, v in fields.items()}))
        db.commit()


@pytest.mark.parametrize(
    "aged", [{"expires_at": timedelta(seconds=1)}, {"last_seen_at": timedelta(hours=25)}]
)
def test_expired_and_idle_sessions_stop_working(
    browser: Callable[..., TestClient], provider: FakeProvider, aged: dict
) -> None:
    client = browser()
    sign_in(client, provider, subject=str(uuid.uuid4()))
    age_sessions(client, **aged)

    assert client.get("/api/auth/me").status_code == 401


def test_an_active_session_stays_alive(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    client = browser()
    sign_in(client, provider, subject=str(uuid.uuid4()))
    age_sessions(client, last_seen_at=timedelta(hours=23))

    assert client.get("/api/auth/me").status_code == 200
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        latest = db.scalar(select(func.max(UserSession.last_seen_at)))
    assert datetime.now(UTC) - latest < timedelta(minutes=1)


@pytest.mark.parametrize("value", ["nonsense", "x" * 5000])
def test_a_made_up_cookie_is_not_a_session(browser: Callable[..., TestClient], value: str) -> None:
    client = browser()
    client.cookies.set(SESSION, value)

    assert client.get("/api/v1/projects").status_code == 401


def test_sign_out_revokes_the_session_on_the_server(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    client = browser()
    sign_in(client, provider, subject="leaver")
    stolen = client.cookies[SESSION]

    response = client.post("/api/auth/logout")

    assert response.json() == {"provider_logout_url": None}
    assert SESSION not in client.cookies
    replay = browser()
    replay.cookies.set(SESSION, stolen)
    assert replay.get("/api/auth/me").status_code == 401
    assert client.post("/api/auth/logout").status_code == 200


def test_sign_out_offers_the_providers_sign_out_when_it_has_one(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    provider.end_session_endpoint = f"{ISSUER}/logout"

    url = browser().post("/api/auth/logout").json()["provider_logout_url"]

    assert url.startswith(f"{ISSUER}/logout?")
    assert parse_qs(urlsplit(url).query)["post_logout_redirect_uri"] == [f"{ORIGIN}/"]


# ---------------------------------------------------------------- every protected route

PUBLIC_API = {
    "/api/health",
    "/api/v1/furniture-templates",
    "/api/v1/catalog",
    "/api/v1/shared/{token}",
    "/api/auth/logout",
}


def api_operations(client: TestClient) -> list[tuple[str, str]]:
    paths = client.app.openapi()["paths"]  # type: ignore[attr-defined]
    return [
        (
            method.upper(),
            re.sub(
                r"\{[a-z_]+\}",
                lambda m: "1" if m.group() == "{revision}" else str(uuid.uuid4()),
                path,
            ),
        )
        for path, operations in paths.items()
        for method in operations
        if path not in PUBLIC_API
    ]


def test_every_other_route_requires_sign_in(browser: Callable[..., TestClient]) -> None:
    """Built from the API description, so a new route cannot be forgotten."""
    client = browser()
    operations = api_operations(client)
    assert len(operations) >= 23

    for method, path in operations:
        response = client.request(method, path, json={})
        assert response.status_code == 401, f"{method} {path} gave {response.status_code}"
        assert response.json()["error"]["code"] == "not_signed_in"


def test_one_user_cannot_reach_anothers_rooms(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    owner, other = browser(), browser()
    sign_in(owner, provider, subject=str(uuid.uuid4()))
    sign_in(other, provider, subject=str(uuid.uuid4()))
    room = create(owner, body=scene(desk()))
    scoped = [
        path
        for path in owner.app.openapi()["paths"]  # type: ignore[attr-defined]
        if "{project_id}" in path
    ]
    # If a route is added under a project, it must be added to the checks below.
    proposals = "/api/v1/projects/{project_id}/proposals"
    runs = "/api/v1/projects/{project_id}/assistant-runs"
    # Proposal and assistant routes are checked across users in test_proposals.py
    # and test_assistant.py.
    # History and room management are checked across users in test_history.py,
    # layout options in test_layouts.py, share links in test_share.py, photos in
    # test_photos.py, archiving and homes in test_history.py, and members, invitations and
    # comments in test_collaboration.py, and photo wall tags, surfaces and room
    # suggestions in test_room_photos.py.
    photos = "/api/v1/projects/{project_id}/photos"
    surfaces = "/api/v1/projects/{project_id}/surfaces"
    history = "/api/v1/projects/{project_id}/revisions"
    shares = "/api/v1/projects/{project_id}/share-links"
    assert sorted(scoped) == [
        "/api/v1/projects/{project_id}",
        "/api/v1/projects/{project_id}/archive",
        runs,
        runs + "/{run_id}",
        runs + "/{run_id}/cancel",
        "/api/v1/projects/{project_id}/comments",
        "/api/v1/projects/{project_id}/comments/{comment_id}",
        "/api/v1/projects/{project_id}/duplicate",
        "/api/v1/projects/{project_id}/home",
        "/api/v1/projects/{project_id}/invites",
        "/api/v1/projects/{project_id}/invites/{invite_id}",
        "/api/v1/projects/{project_id}/layouts",
        "/api/v1/projects/{project_id}/members",
        "/api/v1/projects/{project_id}/members/{member_id}",
        "/api/v1/projects/{project_id}/membership",
        photos,
        photos + "/{photo_id}",
        photos + "/{photo_id}/image",
        photos + "/{photo_id}/walls",
        proposals,
        proposals + "/{proposal_id}",
        proposals + "/{proposal_id}/apply",
        proposals + "/{proposal_id}/reject",
        proposals + "/{proposal_id}/undo",
        history,
        history + "/{revision}",
        history + "/{revision}/restore",
        "/api/v1/projects/{project_id}/room-suggestion",
        "/api/v1/projects/{project_id}/scene",
        shares,
        shares + "/{link_id}",
        surfaces,
        surfaces + "/{surface_id}",
        surfaces + "/{surface_id}/image",
        "/api/v1/projects/{project_id}/unarchive",
    ]

    assert other.get(f"/api/v1/projects/{room['id']}").status_code == 404
    save = {"expected_revision": 1, "scene": scene()}
    assert other.put(f"/api/v1/projects/{room['id']}/scene", json=save).status_code == 404
    assert other.get("/api/v1/projects").json() == []
    assert owner.get(f"/api/v1/projects/{room['id']}").json()["scene"] == scene(desk())


# ---------------------------------------------------------------- cross-site requests


@pytest.mark.parametrize(
    "origin", [None, "null", "https://evil.test", "http://testserver.evil.test", "http://localhost"]
)
def test_state_changing_requests_need_our_origin(
    browser: Callable[..., TestClient], provider: FakeProvider, origin: str | None
) -> None:
    client = browser()
    sign_in(client, provider, subject=str(uuid.uuid4()))
    room = create(client)
    del client.headers["origin"]
    headers = {"origin": origin} if origin else {}

    attempts = [
        client.post("/api/v1/projects", json={"name": "x", "scene": scene()}, headers=headers),
        client.put(
            f"/api/v1/projects/{room['id']}/scene",
            json={"expected_revision": 1, "scene": scene(desk())},
            headers=headers,
        ),
        client.post("/api/auth/logout", headers=headers),
        client.request(
            "DELETE", "/api/v1/account", json={"confirm": "delete my account"}, headers=headers
        ),
    ]

    assert [r.status_code for r in attempts] == [403] * 4
    assert client.get("/api/v1/projects").json()[0]["revision"] == 1


# ---------------------------------------------------------------- account deletion


def delete_account(client: TestClient, confirm: str = "delete my account") -> httpx2.Response:
    return client.request("DELETE", "/api/v1/account", json={"confirm": confirm})


def rows_for(client: TestClient, user: uuid.UUID) -> dict[str, int]:
    queries = {
        "users": select(func.count()).select_from(User).where(User.id == user),
        "identities": select(func.count()).select_from(Identity).where(Identity.user_id == user),
        "sessions": select(func.count())
        .select_from(UserSession)
        .where(UserSession.user_id == user),
        "projects": select(func.count()).select_from(Project).where(Project.owner_id == user),
        "revisions": select(func.count())
        .select_from(SceneRevision)
        .where(SceneRevision.created_by == user),
        "proposals": select(func.count()).select_from(Proposal).where(Proposal.created_by == user),
        "favourites": select(func.count())
        .select_from(CatalogFavourite)
        .where(CatalogFavourite.user_id == user),
    }
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        return {name: db.scalar(query) or 0 for name, query in queries.items()}


def user_id_of(client: TestClient, subject: str) -> uuid.UUID:
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        return db.scalars(select(Identity.user_id).where(Identity.subject == subject)).one()


def test_account_deletion_removes_everything_of_that_user_only(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    leaver_id, stayer_id = str(uuid.uuid4()), str(uuid.uuid4())
    leaver, stayer, second_device = browser(), browser(), browser()
    sign_in(leaver, provider, subject=leaver_id)
    sign_in(second_device, provider, subject=leaver_id)
    sign_in(stayer, provider, subject=stayer_id)
    for client in (leaver, stayer):
        project = create(client, body=scene(desk()))
        suggestion = {
            "base_revision": 1,
            "title": "move",
            "operations": [
                {"op": "move_item", "item_id": "desk", "x_mm": 900, "y_mm": 900, "rotation_deg": 0}
            ],
        }
        url = f"/api/v1/projects/{project['id']}/proposals"
        assert client.post(url, json=suggestion).status_code == 201
        assert client.put("/api/v1/catalog/favourites/rug").status_code == 204
    kept = project
    leaver_user, stayer_user = user_id_of(leaver, leaver_id), user_id_of(stayer, stayer_id)
    stayer_rows = rows_for(stayer, stayer_user)

    response = delete_account(leaver)

    assert response.status_code == 204
    assert SESSION not in leaver.cookies
    assert rows_for(stayer, leaver_user) == dict.fromkeys(stayer_rows, 0)
    assert second_device.get("/api/v1/projects").status_code == 401
    assert rows_for(stayer, stayer_user) == stayer_rows
    assert [p["id"] for p in stayer.get("/api/v1/projects").json()] == [kept["id"]]


def test_account_deletion_needs_the_exact_confirmation(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    client = browser()
    sign_in(client, provider, subject=str(uuid.uuid4()))

    assert delete_account(client, "yes").status_code == 422
    assert client.request("DELETE", "/api/v1/account", json={}).status_code == 422
    assert client.get("/api/auth/me").status_code == 200


# ---------------------------------------------------------------- logs and production


def test_sign_in_codes_are_removed_from_the_access_log() -> None:
    record = logging.LogRecord(
        "uvicorn.access",
        logging.INFO,
        "",
        0,
        '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1:1", "GET", "/api/auth/callback?code=secret-code&state=s", "1.1", 303),
        None,
    )

    assert RedactAuthQuery().filter(record)

    assert "secret-code" not in record.getMessage()
    assert "/api/auth/callback?[redacted]" in record.getMessage()


def test_share_tokens_are_removed_from_the_access_log() -> None:
    token = "Zx9_secret-token-value-0123456789abcdef"
    record = logging.LogRecord(
        "uvicorn.access",
        logging.INFO,
        "",
        0,
        '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1:1", "GET", f"/api/v1/shared/{token}", "1.1", 200),
        None,
    )

    assert RedactAuthQuery().filter(record)

    assert token not in record.getMessage()
    assert "/api/v1/shared/[redacted]" in record.getMessage()


SAFE_PRODUCTION: dict[str, object] = {
    "env": "production",
    "public_url": "https://roomfit.example.com",
    "oidc_issuer": "https://login.example.com",
    "oidc_client_id": "roomfit-web",
    "oidc_client_secret": "a-long-random-production-secret",
    "database_url": "postgresql+psycopg://app:Zr8@db.internal:5432/roomfit",
    "allowed_hosts": ["roomfit.example.com"],
    "storage_endpoint": "https://storage.example.com",
    "storage_secret_key": "a-long-random-storage-secret",
    "proxy_secret": "a-long-random-proxy-secret-of-40-characters",
}


def test_safe_production_settings_start_without_api_docs() -> None:
    app = create_app(Settings(**SAFE_PRODUCTION))  # type: ignore[arg-type]
    assert app.docs_url is None and app.openapi_url is None
    app.state.engine.dispose()


@pytest.mark.parametrize(
    "unsafe",
    [
        {"public_url": "http://roomfit.example.com"},
        {"public_url": "https://localhost:3100"},
        {"oidc_issuer": "http://127.0.0.1:5556/dex"},
        {"oidc_client_secret": "roomfit-local-only-secret"},
        {"oidc_client_secret": "short"},
        {"oidc_client_id": "roomfit-local"},
        {"database_url": "postgresql+psycopg://roomfit:roomfit_local_only@db:5432/roomfit"},
        {"allowed_hosts": ["localhost"]},
        {"allowed_hosts": ["*"]},
        {"rate_limits": False},
        {"proxy_secret": "short"},
        {"storage_endpoint": "http://storage.example.com"},
        {"storage_endpoint": "http://127.0.0.1:8333"},
        {"storage_secret_key": "roomfit-local-only-storage-secret"},
    ],
    ids=lambda d: f"{next(iter(d))}={next(iter(d.values()))}",
)
def test_unsafe_production_settings_refuse_to_start(unsafe: dict) -> None:
    settings = Settings(**{**SAFE_PRODUCTION, **unsafe})  # type: ignore[arg-type]
    assert production_problems(settings)
    with pytest.raises(RuntimeError, match="Unsafe production settings"):
        create_app(settings)


def test_the_local_defaults_are_never_production_safe() -> None:
    assert len(production_problems(Settings(env="production"))) >= 5


# ---------------------------------------------------------------- hardening


def test_https_sign_in_cookie_cannot_be_planted_by_a_subdomain(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    client = browser(public_url="https://testserver")
    client.base_url = httpx2.URL("https://testserver")

    response = client.get("/api/auth/login")

    cookie = response.headers.get_list("set-cookie")[0]
    # Browsers only accept this prefix when Secure, host-only and Path=/.
    assert cookie.startswith("__Host-roomfit_login=")
    lowered = cookie.lower()
    assert "secure" in lowered and "path=/;" in lowered and "domain" not in lowered


def test_a_planted_unprefixed_cookie_is_ignored_on_https(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    attacker, victim = (browser(public_url="https://testserver") for _ in range(2))
    for client in (attacker, victim):
        client.base_url = httpx2.URL("https://testserver")
    sent = start_login(attacker)
    victim.cookies.set(LOGIN_COOKIE, attacker.cookies["__Host-roomfit_login"])

    response = finish_login(victim, provider, sent, subject="attacker")

    assert response.headers["location"] == "https://testserver/?signin=failed"
    assert provider.token_requests == 0


@pytest.mark.parametrize("env", ["development", "production"])
def test_a_public_address_never_starts_with_unsafe_settings(env: str) -> None:
    """Forgetting ROOMFIT_ENV on a server must not skip the safety check."""
    with pytest.raises(RuntimeError, match="Unsafe production settings"):
        create_app(Settings(env=env, public_url="https://roomfit.example.com"))


def test_an_https_provider_cannot_send_users_to_an_unsafe_sign_out_address(
    browser: Callable[..., TestClient], provider: FakeProvider
) -> None:
    provider.end_session_endpoint = "javascript:alert(1)"

    assert browser().post("/api/auth/logout").json() == {"provider_logout_url": None}
