"""DB-API adapter for the private PostgreSQL simulation schema."""
import re
import psycopg

class Record(dict):
    def __getitem__(self,key):
        if isinstance(key,int): return tuple(self.values())[key]
        return super().__getitem__(key)
    def __iter__(self): return iter(self.values())

def record_factory(cursor):
    names=[field.name for field in cursor.description] if cursor.description else []
    return lambda values: Record(zip(names,values))

class Database:
    def __init__(self,url):
        self.connection=psycopg.connect(url,row_factory=record_factory)
        self.connection.execute("set search_path to medgrid, pg_catalog")
    @staticmethod
    def translate(sql):
        ignore=sql.startswith("insert or ignore into")
        sql=sql.replace("insert or ignore into","insert into").replace("?","%s")
        return sql+" on conflict do nothing" if ignore else sql
    def execute(self,sql,args=()):
        if sql=="begin immediate":
            # Serialize simulation writers, including the queue, across processes.
            return self.connection.execute("select pg_advisory_xact_lock(67942117)")
        return self.connection.execute(self.translate(sql),args)
    def executescript(self,script):
        self.execute("begin immediate")
        self.connection.execute("create schema if not exists medgrid")
        for query in script.split(";"):
            if query.strip(): self.connection.execute(query)
        self.commit()
    def executemany(self,sql,rows):
        with self.connection.cursor() as cur: cur.executemany(self.translate(sql),rows)
    def commit(self): self.connection.commit()
    def close(self): self.connection.close()
    def __enter__(self): return self
    def __exit__(self,kind,value,tb):
        if kind: self.connection.rollback()
        else: self.connection.commit()
