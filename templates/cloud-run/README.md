# Cloud Run template

Not built yet. This is the planned default way for a customer to deploy a Melony SDK server, in **their own** Google Cloud project:

- **Cloud Run** runs the server (the free tier covers small agents).
- **Secret Manager** holds the platform API key.
- **Firestore** holds the session index (session → user), through a `SessionStore`.

The customer owns the project, the key, the data and the bill. Nothing calls home to Melony.
