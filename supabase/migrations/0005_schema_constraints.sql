-- 0005_schema_constraints.sql — add missing NOT NULL constraints for data integrity.
-- razorpay_order_id and message should never be null when inserted via the API.

-- First, handle any existing rows with null razorpay_order_id (shouldn't exist, but be safe)
delete from superchats where razorpay_order_id is null and status = 'created' and created_at < now() - interval '1 hour';

-- Add NOT NULL constraint for razorpay_order_id
alter table superchats
  alter column razorpay_order_id set not null;

-- Add NOT NULL constraint for message
alter table superchats
  alter column message set not null;
