export interface AppEnvironment {
  production: boolean;
  useEmulators: boolean;
  firebase: {
    projectId: string;
    apiKey: string;
    authDomain: string;
    appId: string;
    /** Número do projeto, usado pelas notificações (Firebase Cloud Messaging). */
    messagingSenderId: string;
  };
  emulators?: {
    host: string;
    authPort: number;
    firestorePort: number;
  };
}
