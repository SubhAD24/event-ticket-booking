# Keep inventory and booking changes in one transaction

Two customers can read the same final seat. Booking locks the event row with SELECT FOR UPDATE, samples clock_timestamp() after acquiring the lock, and checks stock and start time. Cancellation acquires the event lock before locking the booking. A failed transaction rolls back both writes. Concurrent writes to one event wait for that row. The last-seat race and double-cancellation tests exercise these outcomes.
