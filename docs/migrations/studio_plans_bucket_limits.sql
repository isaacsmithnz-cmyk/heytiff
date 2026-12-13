-- studio-plans was the one bucket with no size or type limit (security check,
-- 12 December 2026). Every upload already goes through a signed slot the server
-- makes, but a slot took any file of any size.
--
-- Its types match the images the documents bucket takes, plus PDF: the studio's
-- drop zones accept any image/* a person drags in and upload it under its own
-- type, and plans are copied across from documents, so a PNG/JPEG/PDF-only list
-- would refuse a dropped WebP or GIF that works today. 50 MB matches documents,
-- so a copy from there always fits; the largest plan stored is 21 MB.
--
-- Applied to the live database 13 December 2026.

update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['image/png','image/jpeg','image/gif','image/webp','image/avif','image/heic','application/pdf']
where id = 'studio-plans';
