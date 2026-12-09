FROM node:22-slim

WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY . .

ARG API_ONLY=false
ARG VITE_API_BASE_URL=""

ENV NODE_ENV=production
ENV PORT=3000
ENV API_ONLY=${API_ONLY}

RUN if [ "$API_ONLY" != "true" ]; then VITE_API_BASE_URL="$VITE_API_BASE_URL" npm run build; fi

EXPOSE 3000

CMD ["node", "server.ts"]
