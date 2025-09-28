# syntax=docker/dockerfile:1
FROM nginx:stable-alpine AS runtime

# Copy static site assets into nginx's web root
COPY index.html /usr/share/nginx/html/
COPY assets /usr/share/nginx/html/assets

EXPOSE 80

# Rely on nginx default CMD
