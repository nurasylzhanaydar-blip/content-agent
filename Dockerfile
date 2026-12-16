FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production TZ=Asia/Almaty
COPY --from=build /app ./
VOLUME /app/data
EXPOSE 3000
CMD ["npm", "start"]
