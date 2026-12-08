-- Brand refresh (MIQ-121): the default spaces get their own accents, never the brand green:
-- Personal violet, Work blue. Only spaces still named Personal / Work with no accent yet (or the
-- old defaults) change, so an accent the user picked is kept.
UPDATE "spaces" SET "accent" = '#6c5ce7'
WHERE "name" = 'Personal' AND ("accent" IS NULL OR lower("accent") = '#6b8fff');--> statement-breakpoint
UPDATE "spaces" SET "accent" = '#2b5bdc'
WHERE "name" = 'Work' AND ("accent" IS NULL OR lower("accent") = '#6b8fff');
