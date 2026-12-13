// Compile-time check: both official clients fit FirestoreLike.
import { Firestore } from "@google-cloud/firestore"
import { getFirestore } from "firebase-admin/firestore"
import { firestoreSessionStore, firestoreUsageStore } from "../src/index.js"

firestoreSessionStore(new Firestore())
firestoreUsageStore(getFirestore())
