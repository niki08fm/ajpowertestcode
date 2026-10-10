# Procurement source decisions

Select approved PRNs in Procurement → Pending PRNs, then click **Request Store** beside **Raise purchase order**. The Store request dialog shows the selected demand, available stock and relevant refills. **View PRN** is read-only reference material.

- Request from Store reserves only currently available stock using dispatch instructions. Split sourcing is supported: request part from Store and compare supplier offers for the remaining demand.
- Stock visibility separates physical stock, held quantities, current availability, approved incoming quantities and incoming allocations. Only confirmed GRNs change physical stock. Conditional balances assume all outstanding approved receipts arrive before further dispatches. Draft, returned and submitted POs are visible but excluded from those balances. No refill ETA is estimated.
- Refill details are directly visible: PO link, status, actual creation date and age (such as “Raised 3 days ago”), supplier, ordered, confirmed received, outstanding and committed quantities. Completed receipts remain visible. Incoming commitments are remaining PRN PO allocations after GRN releases, capped at the outstanding PO quantity. Site-delivered POs and cancelled POs are excluded.
- Supplier comparisons remain in **Compare rates**, separate from the Store request dialog. Missing quotation terms remain unspecified.
- Supplier comparison terms include delivery days after order, destination (Site or Store), quote date and validity. Store delivery lead time is not a Site ETA. A PO can prefill its destination and expected delivery from the chosen offer; those remain editable.
- Store requests reduce **To buy**, while **Asked for** preserves the original PRN quantity. **From Store** records requested stock. Sending a request closes the dialog, clears the selection and refreshes Pending PRNs. Select the remaining PRNs again and use **Raise purchase order** to buy the balance. Fully allocated PRNs leave the default pending list. Shared item stock is allocated to selected PRNs needed soonest first.
- With no stock or refill data, the dialog shows a short empty-state explanation and remaining quantities, without empty refill or supplier tables.
- Store defaults to all approved pending PRNs. Only instructed quantities enable dispatch. Procurement owns new alternate-source transfer requests; the sending Site still accepts or declines them, and existing transfer records remain available.

## API additions

- `GET /procurement/decide?indentId=:id&show=ALL` retains `rows` and `stock`, and adds `offers`, latest `reviews`, and make-specific `demandLines`. Each stock item includes refill documents and derived projections.
- `GET /procurement/decide?indentIds=1,2&show=OPEN` returns source options for only the selected approved PRNs. Store requests require one branch; mixed-branch and invalid selections are rejected.
- `POST /procurement/reviews` accepts `{ indentId, itemId, note }`. Requires an approved PRN with undecided demand; records the note and audit event in one transaction.
- `PATCH /comparisons/:id/suppliers/:csId` adds nullable `deliveryDays`, `deliveryDestination`, `quoteDate`, and `validUntil`. Terms can only change while the comparison is a draft. Dates must be valid and validity cannot end before the quote date.

Migration `035_procurement_source_visibility.sql` adds quote terms and append-only sourcing review records. The existing setup runner tracks the complete filename, so this migration is independent of `035_department_logins.sql`. Apply through the normal backend startup; no database reset is required.
