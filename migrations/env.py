from alembic import context

from garmin_playground.db import make_engine
from garmin_playground.models import Base

target_metadata = Base.metadata


def run_migrations_online() -> None:
    conn = context.config.attributes.get("connection")
    if conn is None:  # `alembic upgrade head` desde la CLI
        with make_engine().connect() as conn:
            context.configure(connection=conn, target_metadata=target_metadata, render_as_batch=True)
            with context.begin_transaction():
                context.run_migrations()
            conn.commit()
    else:
        context.configure(connection=conn, target_metadata=target_metadata, render_as_batch=True)
        with context.begin_transaction():
            context.run_migrations()


run_migrations_online()
