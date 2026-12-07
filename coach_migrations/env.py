from alembic import context

from garmin_playground.coach.db import CoachBase, make_coach_engine

target_metadata = CoachBase.metadata


def run() -> None:
    conn = context.config.attributes.get("connection")
    if conn is None:  # `alembic -x ... upgrade head` desde la CLI
        with make_coach_engine().connect() as conn:
            context.configure(connection=conn, target_metadata=target_metadata, render_as_batch=True)
            with context.begin_transaction():
                context.run_migrations()
            conn.commit()
    else:
        context.configure(connection=conn, target_metadata=target_metadata, render_as_batch=True)
        with context.begin_transaction():
            context.run_migrations()


run()
