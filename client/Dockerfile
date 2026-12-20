FROM node:20-alpine AS dev
WORKDIR /app
COPY client/package.json client/package-lock.json ./
COPY shared /shared
RUN npm ci
COPY client/ .
EXPOSE 5173
CMD ["./node_modules/.bin/vite", "--host", "0.0.0.0", "--port", "5173"]

FROM dev AS build
ARG VITE_API_URL=/api
ENV VITE_API_URL=${VITE_API_URL}
RUN npm run build

FROM nginx:alpine AS prod
COPY client/nginx.conf /etc/nginx/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
ENV PORT=80
ENV API_UPSTREAM=http://server:4000
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1:${PORT}/ || exit 1
CMD ["/bin/sh", "-c", "envsubst '${PORT} ${API_UPSTREAM}' < /etc/nginx/default.conf.template > /etc/nginx/conf.d/default.conf && exec nginx -g 'daemon off;'"]
