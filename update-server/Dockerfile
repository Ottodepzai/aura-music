FROM node:22-alpine
WORKDIR /app
COPY package.json server.mjs ./
COPY public ./public
RUN mkdir -p /app/releases
ENV PORT=4010
EXPOSE 4010
CMD ["node", "server.mjs"]
