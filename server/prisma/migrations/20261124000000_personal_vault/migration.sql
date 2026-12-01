CREATE TABLE "PersonalEntry" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "username" TEXT,
    "tags" TEXT[] NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "fields" TEXT[] NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PersonalEntry_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PersonalEntry_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "PersonalEntry_ownerId_archived_updatedAt_idx" ON "PersonalEntry"("ownerId", "archived", "updatedAt");
