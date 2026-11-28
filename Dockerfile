# One container: the React website is built and served by the .NET API.
# Used by Render (render.yaml) but works on any Docker host.

# ---- 1. Build the website ----
FROM node:22-bookworm-slim AS web
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npx vite build --outDir /out/wwwroot --emptyOutDir

# ---- 2. Build the API ----
FROM mcr.microsoft.com/dotnet/sdk:9.0 AS api
WORKDIR /src
COPY backend/RestroQR.Api/RestroQR.Api.csproj backend/RestroQR.Api/
RUN dotnet restore backend/RestroQR.Api/RestroQR.Api.csproj
COPY backend/ backend/
RUN dotnet publish backend/RestroQR.Api/RestroQR.Api.csproj -c Release -o /app --no-restore

# ---- 3. Run ----
FROM mcr.microsoft.com/dotnet/aspnet:9.0
WORKDIR /app
COPY --from=api /app ./
COPY --from=web /out/wwwroot ./wwwroot
RUN mkdir -p wwwroot/uploads
ENV ASPNETCORE_ENVIRONMENT=Production \
    ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
ENTRYPOINT ["dotnet", "RestroQR.Api.dll"]
