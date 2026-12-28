ALTER TABLE "cash_users" ADD COLUMN "assignedLevel" TEXT,
  ADD CONSTRAINT "cash_users_assigned_level_check" CHECK ("assignedLevel" IN ('coo', 'accountant'));
