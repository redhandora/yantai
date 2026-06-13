# 构建阶段：装依赖 + 构建前端
FROM node:22-alpine AS build
WORKDIR /app
# better-sqlite3 无对应 musl 预编译包时需要编译工具链
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json ./
RUN npm ci
COPY src ./src
COPY web ./web
RUN npm run build

# 运行阶段：只带生产依赖与构建产物
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && apk del python3 make g++
COPY src ./src
COPY --from=build /app/web/dist ./web/dist
EXPOSE 8080
CMD ["node", "src/index.js"]
