# Preserve customer booking history

Admin deletion sets archived_at and removes the event from discovery. A future event with confirmed tickets returns 409 so customers retain their tickets and cancellation rights. Existing event codes remain reserved. Archived rows retain foreign-key references, and past purchases keep their original totals. The archival integration case exercises this lifecycle.
