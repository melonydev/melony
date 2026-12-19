---
"@melony/server": minor
"@melony/react": minor
---

Attachments can go to your own storage. `attachments.store(file, { user })` runs in your server for each file: return a reference (e.g. an invoice ID) and the agent gets the file's name, type and that reference instead of its bytes, or return undefined to send the file to the model as before. With `store`, any file type can be accepted. The chat shows the file as usual, in history too. The composer also recognizes `.xlsx` files the browser gives no type.
