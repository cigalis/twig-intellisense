# Real PHP tools the extension runs, to check their actual output: Twig-CS-Fixer now, Symfony's console later.
#   docker build -t twig-intellisense-php test/php
#   docker run --rm -v "$PWD/test/fixtures/workspace:/app" twig-intellisense-php twig-cs-fixer lint --report=github templates
FROM php:8.4-cli
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer
RUN apt-get update && apt-get install -y --no-install-recommends git unzip && rm -rf /var/lib/apt/lists/*
WORKDIR /tools
COPY composer.json ./
RUN composer install --no-interaction --no-progress
ENV PATH="/tools/vendor/bin:${PATH}"
WORKDIR /app
