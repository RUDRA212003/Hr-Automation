from pydantic import BaseModel, EmailStr, Field
from typing import Optional


class ContactCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    company: Optional[str] = None
    selected: bool = True


class ContactUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    email: Optional[EmailStr] = None
    company: Optional[str] = None
    selected: Optional[bool] = None
    status: Optional[str] = None


class BulkContactItem(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    company: Optional[str] = None


class BulkContactsRequest(BaseModel):
    raw_text: Optional[str] = None
    contacts: Optional[list[BulkContactItem]] = None
    replace_selection: bool = True


class SelectionUpdateRequest(BaseModel):
    contact_ids: Optional[list[int]] = None
    selected: bool


class EmailOverride(BaseModel):
    subject: Optional[str] = None
    title: Optional[str] = None
    body: Optional[str] = None


class EmailRequest(BaseModel):
    contact_ids: list[int] = Field(min_length=1)
    subject: str = Field(min_length=1)
    title: str = Field(default="Exploring Software Engineer Opportunities")
    body: str = Field(min_length=1)
    allow_sent: bool = False
    test_mode: bool = False
    overrides: dict[int, EmailOverride] = Field(default_factory=dict)


class SettingsUpdate(BaseModel):
    gmail_email: Optional[str] = None
    gmail_app_password: Optional[str] = None
    delay_seconds: Optional[int] = Field(default=None, ge=0, le=3600)
    subject: Optional[str] = None
    title: Optional[str] = None
    body: Optional[str] = None
    test_mode: Optional[bool] = None
