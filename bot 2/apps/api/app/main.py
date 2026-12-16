from fastapi import FastAPI, Depends, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from sqlalchemy import select, func
from pydantic import BaseModel, Field
from .database import Base, engine, get_db
from .models import Account, Match, Room, RoomPlayer
from .providers import get_provider

Base.metadata.create_all(bind=engine)
app = FastAPI(title="LevelUp System API", version="0.1.0", description="Simulador local; integração oficial indisponível sem documentação do provedor.")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:3000"], allow_methods=["*"], allow_headers=["*"])

class AccountCreate(BaseModel):
    uid: str = Field(min_length=1, max_length=64)
    nickname: str = Field(default="", max_length=80)
    region: str = Field(default="BR", max_length=16)
    target_level: int = Field(default=10, ge=1, le=100)
class TargetUpdate(BaseModel): target_level: int = Field(ge=1, le=100)
class PlayerAdd(BaseModel): uid: str = Field(min_length=1, max_length=64); nickname: str = Field(max_length=80)
class RoomCreate(BaseModel): name: str = Field(default="Sala personalizada", max_length=80); capacity: int = Field(default=48, ge=2, le=48)

def account_json(a):
    return {"id":a.id,"uid":a.uid,"nickname":a.nickname,"region":a.region,"level":a.level,"target_level":a.target_level,"experience":a.experience,"matches":a.matches,"status":a.status,"updated_at":a.updated_at}

@app.get("/api/v1/health")
def health(): return {"status":"ok","provider":"mock"}

@app.get("/api/v1/accounts")
def accounts(q: str = "", status: str = "", limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0), db: Session = Depends(get_db)):
    stmt=select(Account).order_by(Account.created_at.desc()).offset(offset).limit(limit)
    if q: stmt=stmt.where((Account.uid.contains(q)) | (Account.nickname.contains(q)))
    if status: stmt=stmt.where(Account.status==status)
    return [account_json(a) for a in db.scalars(stmt)]

@app.post("/api/v1/accounts", status_code=201)
def create_account(body: AccountCreate, db: Session = Depends(get_db)):
    if db.scalar(select(Account).where(Account.uid==body.uid)): raise HTTPException(409,"UID already exists")
    a=Account(**body.model_dump()); db.add(a); db.commit(); db.refresh(a); return account_json(a)

@app.patch("/api/v1/accounts/{account_id}/target")
def target(account_id: str, body: TargetUpdate, db: Session = Depends(get_db)):
    a=db.get(Account,account_id)
    if not a: raise HTTPException(404,"Account not found")
    a.target_level=body.target_level
    if a.level>=a.target_level: a.status="Completed"
    db.commit(); return account_json(a)

@app.post("/api/v1/accounts/{account_id}/levelup")
def levelup(account_id: str, db: Session = Depends(get_db)):
    a=db.get(Account,account_id)
    if not a: raise HTTPException(404,"Account not found")
    if a.status=="Paused": raise HTTPException(409,"Account is paused")
    if a.level>=a.target_level: a.status="Completed"; db.commit(); return {"account":account_json(a),"simulation":True}
    a.status="Processing"
    result=get_provider().play_match(a.uid)
    a.experience+=result["xp"]; a.matches+=1; a.level=min(a.target_level, a.level+max(1,result["xp"]//100)); a.status="Completed" if a.level>=a.target_level else "Queued"
    m=Match(account_id=a.id,xp_gained=result["xp"],duration_seconds=result["duration_seconds"]); db.add(m); db.commit(); db.refresh(a)
    return {"account":account_json(a),"match":{"id":m.id,"xp_gained":m.xp_gained,"duration_seconds":m.duration_seconds,"simulated":True}}

@app.post("/api/v1/accounts/{account_id}/pause")
def pause(account_id: str, db: Session = Depends(get_db)):
    a=db.get(Account,account_id)
    if not a: raise HTTPException(404,"Account not found")
    a.status="Paused" if a.status!="Paused" else "Queued"; db.commit(); return account_json(a)

@app.get("/api/v1/matches")
def matches(db: Session=Depends(get_db)):
    return [{"id":m.id,"account_id":m.account_id,"xp_gained":m.xp_gained,"duration_seconds":m.duration_seconds,"status":m.status,"created_at":m.created_at} for m in db.scalars(select(Match).order_by(Match.created_at.desc()).limit(200))]

@app.get("/api/v1/rooms")
def rooms(db: Session=Depends(get_db)):
    return [{"id":r.id,"name":r.name,"status":r.status,"capacity":r.capacity,"players":db.scalar(select(func.count()).select_from(RoomPlayer).where(RoomPlayer.room_id==r.id))} for r in db.scalars(select(Room).order_by(Room.created_at.desc()))]
@app.post("/api/v1/rooms",status_code=201)
def create_room(body: RoomCreate,db:Session=Depends(get_db)):
    r=Room(**body.model_dump());db.add(r);db.commit();db.refresh(r);return {"id":r.id,"name":r.name,"status":r.status,"capacity":r.capacity,"players":0}
@app.post("/api/v1/rooms/{room_id}/players",status_code=201)
def add_player(room_id:str,body:PlayerAdd,db:Session=Depends(get_db)):
    r=db.get(Room,room_id)
    if not r: raise HTTPException(404,"Room not found")
    if r.status!="Waiting": raise HTTPException(409,"Room is not accepting players")
    if db.scalar(select(func.count()).select_from(RoomPlayer).where(RoomPlayer.room_id==room_id))>=r.capacity: raise HTTPException(409,"Room is full")
    p=RoomPlayer(room_id=room_id,**body.model_dump());db.add(p);db.commit();return {"id":p.id,"uid":p.uid,"nickname":p.nickname}
@app.post("/api/v1/rooms/{room_id}/start")
def start_room(room_id:str,db:Session=Depends(get_db)):
    r=db.get(Room,room_id)
    if not r: raise HTTPException(404,"Room not found")
    if r.status!="Waiting": raise HTTPException(409,"Room already started or closed")
    r.status="Running";db.commit();return {"id":r.id,"status":r.status,"simulated":True}

@app.get("/api/v1/statistics")
def stats(db:Session=Depends(get_db)):
    total=db.scalar(select(func.count()).select_from(Account)) or 0
    completed=db.scalar(select(func.count()).select_from(Account).where(Account.status=="Completed")) or 0
    running=db.scalar(select(func.count()).select_from(Room).where(Room.status=="Running")) or 0
    return {"accounts":total,"completed":completed,"processing":db.scalar(select(func.count()).select_from(Account).where(Account.status=="Processing")) or 0,"matches":db.scalar(select(func.count()).select_from(Match)) or 0,"experience":db.scalar(select(func.coalesce(func.sum(Match.xp_gained),0))) or 0,"active_rooms":running,"provider":"mock","simulated":True}
