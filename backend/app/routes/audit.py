from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from app.routes.deps import Db, LogReader
from app.schemas import LogPage
from app.services import audit

router = APIRouter(prefix="/api/audit-log", tags=["audit log"])


@router.get("")
def read(
    reader: LogReader,
    db: Db,
    kind: audit.Kind = "all",
    person: UUID | None = None,
    before: Annotated[int | None, Query(ge=1)] = None,
) -> LogPage:
    return audit.read(db, reader, kind, person, before)
