-- v4.4.0 (mejora 5): galería de fotos por ejemplar.
-- URL de Cloudinary (la subida pasa por /api/upload, la misma vía que
-- la foto principal). Soft delete con deletedAt. FK en cascada: borrar
-- la paloma (o la cuenta) arrastra sus fotos de galería.

CREATE TABLE "pigeon_photos" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "pigeonId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "pigeon_photos_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "pigeon_photos_userId_pigeonId_idx" ON "pigeon_photos"("userId", "pigeonId");
CREATE INDEX "pigeon_photos_userId_idx" ON "pigeon_photos"("userId");

ALTER TABLE "pigeon_photos" ADD CONSTRAINT "pigeon_photos_pigeonId_fkey" FOREIGN KEY ("pigeonId") REFERENCES "pigeons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pigeon_photos" ADD CONSTRAINT "pigeon_photos_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
