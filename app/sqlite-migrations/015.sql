-- WHY: InteLIS says why it did not take a result. A result can arrive before
-- its sample is registered, and only those results are sent again later.
ALTER TABLE orders ADD COLUMN lims_sync_reason TEXT DEFAULT NULL;
