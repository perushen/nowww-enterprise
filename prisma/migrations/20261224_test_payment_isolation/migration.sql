-- Additive terminal sandbox receipt states. Never rewrite a historical PAID
-- booking: legacy test settlements require explicit operator reconciliation.
ALTER TYPE "PaymentStatus" ADD VALUE 'TEST_PAID';
ALTER TYPE "PaymentStatus" ADD VALUE 'TEST_REFUNDED';
