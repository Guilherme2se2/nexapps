from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    database_url: str = "sqlite:///./levelup.db"
    redis_url: str = "redis://localhost:6379/0"
    provider: str = "mock"
    jwt_secret: str = "development-only-change-me"
    token_minutes: int = 60

settings = Settings()
