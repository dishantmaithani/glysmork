from sqlalchemy import create_engine
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker

from onboarding_service.config import DATABASE_URL

# pre_ping/recycle: the server drops idle database connections. Without these the
# next chat message reused a dead connection and failed ("SSL connection has been
# closed unexpectedly"), so the AI chat stopped answering.
_engine_args = {} if DATABASE_URL.startswith('sqlite') else {'pool_pre_ping': True, 'pool_recycle': 300}
engine = create_engine(DATABASE_URL, **_engine_args)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
