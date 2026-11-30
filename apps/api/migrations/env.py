from alembic import context
from sqlalchemy import NullPool, create_engine

from roomfit.config import Settings
from roomfit.db.models import Base

# An explicit URL (tests) wins over the environment.
url = context.config.get_main_option("sqlalchemy.url") or Settings().database_url

# NullPool: the connection really closes when the migration run ends.
with create_engine(url, poolclass=NullPool).connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()
