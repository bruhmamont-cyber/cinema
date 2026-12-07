Здесь лежат постеры фильмов (имя файла = slug фильма, формат JPG, лучше 2:3, например 600x900).
Сейчас это оригинальные нарисованные заглушки, а не официальные афиши. Чтобы поставить настоящую афишу, замените файл с тем же именем и пересоберите сайт: docker compose up -d --build web
Файлы: street-fighter.jpg, other-mommy.jpg, verity.jpg, clayface.jpg, resident-evil.jpg, spider-man-brand-new-day.jpg, practical-magic-2.jpg
Можно и без файлов: вставьте ссылку на картинку в админке в карточке фильма.

Официальные афиши: node scripts/fetch-posters.mjs (инструкция в docs/ЗАПУСК.md).
