FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

RUN mkdir -p /app/storage/uploads

EXPOSE 3000

CMD ["npm", "start"]
