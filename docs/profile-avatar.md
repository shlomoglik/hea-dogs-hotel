# Private profile avatar in the demo

[#12](https://github.com/shlomoglik/hea-dogs-hotel/issues/12) adds one optional personal photo under **My account** in the isolated demo. Choose a JPEG, PNG or WebP up to 512 KiB. Uploads are checked and re-encoded using the same byte, pixel and metadata rules as dog photos. Replacing the photo overwrites its single private derivative. Removing it deletes that document. Both actions are independent of saving contact details.

`GET /api/user/avatar` returns the current account's derivative or an empty result. `POST /api/user/avatar/update` accepts a replacement or a removal for the authenticated owner. Both derive ownership from the existing authenticated session. The API neither accepts another account's ID nor issues a public URL. The browser releases its temporary object URL when it changes or leaves the view. Firestore's existing default-deny rules cover the private document.

Hosted builds omit the profile photo controls, and the API refuses hosted storage access. A private hosted storage and billing decision, retention and account-deletion integration, and live verification require separate approval. The dog gallery remains independent.
