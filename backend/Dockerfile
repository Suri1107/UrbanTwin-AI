FROM python:3.12-slim AS local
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

FROM python:3.12-slim AS city
WORKDIR /srv
COPY app/install_city.py ./
RUN python install_city.py

FROM local AS hosted
ENV URBANTWIN_CITY_MAP_DIR=/srv/city-map
COPY --from=city /srv/city-map/ /srv/city-map/
USER root
RUN chown -R 65534:65534 /srv/city-map/metro
USER 65534:65534
