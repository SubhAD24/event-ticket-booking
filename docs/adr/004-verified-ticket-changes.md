# Authorise the quantity before returning inventory

The default owner cancellation uses a bare POST to return all remaining seats before the event starts. The optional quantity workflow must be enabled with VERIFIED_CANCELLATION=1. For this workflow, a cancellation challenge binds the customer, booking, quantity and SMS destination. Initial mobile enrolment requires the account password and proof of access to the phone. A customer with a linked phone always receives codes there. The database holds a keyed digest of the code, its expiry, and a failed-attempt count. Development delivery is explicitly enabled on the API process.

Confirmation locks the event and booking in the same order as other booking changes. It verifies the challenge and updates the verified phone, cumulative cancelled quantity and available seats within one transaction. A full cancellation sets the original cancellation timestamp. A partial cancellation preserves the original purchase and the remaining valid tickets. Concurrent retries can consume a challenge only once.

Password recovery uses separate email challenges. Resetting the password increments the session version in the same transaction. Protected routes check that version against the current user row.
