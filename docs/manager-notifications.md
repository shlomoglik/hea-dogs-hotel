# Manager notification simulation

[#17](https://github.com/shlomoglik/hea-dogs-hotel/issues/17) adds a local simulation. Successful customer submission writes one pending job in the booking transaction. A draft or rejected transition writes no job. A replay of an already committed request keeps its original job. This queue is separate from customer email and live booking updates.

In the isolated demo only, a signed-in manager can opt in or out with `PATCH /api/admin/notifications/preference` and `{"enabled":true}` or `false`. The preference applies to the caller. The simulator checks current manager role, active synthetic Auth identity and explicit preference. With the demo emulator pair running, run `node scripts/demo.mjs manager-notifications` for one pass over at most 50 pending jobs. The command reports counts. There is no background scheduler or transport beyond the private fake inbox.

A receipt contains the event kind and a read-only HEA route with an opaque routing ID. Personal fields, dates, notes, tokens and approval commands are absent. The link requires a current manager role and the recipient's simulated receipt even if someone forwards it. The visible page reads the exact booking through the authenticated API. Turning off the preference stops future deliveries.

Fake receipts and the delivery audit commit atomically. The audit records the simulated count and time. An interrupted or failed simulation stays pending for another pass and does not write to the booking. A successful pass with no eligible recipients records count zero. Real delivery, subscription storage, manager preference UI and hosted behavior remain separate.
