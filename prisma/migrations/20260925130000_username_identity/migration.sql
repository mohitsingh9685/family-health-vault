ALTER TABLE "User" ADD COLUMN "username" TEXT;
ALTER TABLE "User" ALTER COLUMN "email" DROP NOT NULL;

-- Preserve every account and password. Allocate deterministic suffixes for
-- collisions after normalizing old email prefixes into valid usernames.
DO $$
DECLARE
  account RECORD;
  base_name TEXT;
  candidate TEXT;
  suffix TEXT;
  counter INTEGER;
BEGIN
  FOR account IN SELECT id, email FROM "User" ORDER BY "createdAt", id LOOP
    base_name := lower(split_part(account.email, '@', 1));
    base_name := regexp_replace(base_name, '[^a-z0-9._]', '_', 'g');
    base_name := regexp_replace(base_name, '\.{2,}', '.', 'g');
    base_name := regexp_replace(base_name, '^[._]+|[._]+$', '', 'g');
    IF length(base_name) < 3 THEN base_name := 'user_' || base_name; END IF;
    base_name := regexp_replace(left(base_name, 30), '[._]+$', '');
    candidate := base_name;
    counter := 1;
    WHILE EXISTS (SELECT 1 FROM "User" WHERE username = candidate) LOOP
      counter := counter + 1;
      suffix := '_' || counter;
      candidate := left(base_name, 30 - length(suffix)) || suffix;
    END LOOP;
    UPDATE "User" SET username = candidate, "sessionVersion" = "sessionVersion" + 1 WHERE id = account.id;
  END LOOP;
END $$;

ALTER TABLE "User" ALTER COLUMN "username" SET NOT NULL;
CREATE UNIQUE INDEX "User_username_key" ON "User" (username);
ALTER TABLE "User" ADD CONSTRAINT "User_username_format_check" CHECK (
  username = lower(username)
  AND length(username) BETWEEN 3 AND 30
  AND username ~ '^[a-z0-9][a-z0-9._]*[a-z0-9]$'
  AND position('..' in username) = 0
);
