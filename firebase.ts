// Fixed the import for initializeApp from firebase/app and cleaned up leading newlines.
import { initializeApp } from 'firebase/app';
import { getDatabase, ref, set, onValue, update, remove, get } from 'firebase/database';

const firebaseConfig = {
  apiKey: "AIzaSyCUvDUDrj1MofAFRYeDrGP7OoIz0qX0iW8",
  authDomain: "dudogame-44b81.firebaseapp.com",
  databaseURL: "https://dudogame-44b81-default-rtdb.europe-west1.firebasedatabase.app/",
  projectId: "dudogame-44b81",
  storageBucket: "dudogame-44b81.firebasestorage.app",
  messagingSenderId: "681233339238",
  appId: "1:681233339238:web:c8ed065e83227b6bd22ea7"
};

const app = initializeApp(firebaseConfig);
export const db = getDatabase(app);

export const getRoomRef = (roomId: string) => ref(db, `rooms/${roomId}`);

export const createLocalPlayer = () => {
  let pid = sessionStorage.getItem('dudo_playerId');
  if (!pid) {
    pid = Math.random().toString(36).substring(2, 9);
    sessionStorage.setItem('dudo_playerId', pid);
  }
  return pid;
};