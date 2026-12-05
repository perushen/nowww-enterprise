-- Enforce durable original-reference fences across rolling deployments and
-- older application binaries that share the trip lock but do not read fences.
-- All trip_ identities are checked, regardless of their claimed booking type.
CREATE FUNCTION "guard_transport_recovery_booking"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."id" IS NOT DISTINCT FROM OLD."id"
    AND NEW."userId" IS NOT DISTINCT FROM OLD."userId" THEN
    RETURN NEW;
  END IF;
  IF left(NEW."id", 5) <> 'trip_' THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW."id", 0));
  IF EXISTS (
    SELECT 1 FROM "TransportRecoveryRequest" r
    WHERE r."userId" = NEW."userId" AND r."quoteId" = substring(NEW."id" FROM 6)
      AND (r."status" <> 'OPEN' OR EXISTS (
        SELECT 1 FROM "TransportRecoveryDecision" d WHERE d."requestId" = r."id"
      ))
  ) THEN
    RAISE EXCEPTION 'Original transport reference is closed; check its recorded resolution'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "transport_recovery_booking_fence"
  BEFORE INSERT OR UPDATE OF "id", "userId" ON "Booking"
  FOR EACH ROW EXECUTE FUNCTION "guard_transport_recovery_booking"();
