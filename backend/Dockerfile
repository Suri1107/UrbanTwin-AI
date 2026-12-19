FROM python:3.12-slim
WORKDIR /srv
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY requirements.in constraints.txt ./
RUN pip install --no-cache-dir -c constraints.txt -r requirements.in
COPY app/ app/
COPY supabase-root.crt ./
COPY alembic.ini ./
COPY migrations/ migrations/
RUN mkdir -p /srv/metro && chown 65534:65534 /srv/metro
USER 65534:65534
CMD ["python","-m","uvicorn","app.main:app","--host","0.0.0.0","--port","8000"]
