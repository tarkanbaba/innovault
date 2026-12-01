CREATE TABLE "Favorite" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "entryId" TEXT,
    "personalEntryId" TEXT,
    CONSTRAINT "Favorite_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Favorite_one_target" CHECK (("entryId" IS NULL) <> ("personalEntryId" IS NULL)),
    CONSTRAINT "Favorite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Favorite_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "Entry"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Favorite_personalEntryId_fkey" FOREIGN KEY ("personalEntryId") REFERENCES "PersonalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Favorite_userId_entryId_key" ON "Favorite"("userId", "entryId");
CREATE UNIQUE INDEX "Favorite_userId_personalEntryId_key" ON "Favorite"("userId", "personalEntryId");
CREATE INDEX "Favorite_entryId_idx" ON "Favorite"("entryId");
CREATE INDEX "Favorite_personalEntryId_idx" ON "Favorite"("personalEntryId");
