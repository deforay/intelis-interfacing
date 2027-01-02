-- WHY: an instrument sends its controls in the same way as samples. InteLIS
-- keeps them apart from the results of patients. Empty for a sample.
ALTER TABLE orders ADD COLUMN control_type TEXT DEFAULT NULL;
