# BibuBots – Mobile (Expo)

```bash
npx expo start          # Dev-Server (Expo Go oder Development Build)
npx tsc --noEmit        # Typprüfung
```

Beim ersten Start fragt die App nach der Server-Adresse (z. B. `https://bibu.example.com`)
und meldet sich per E-Mail und Passwort an. Push-Benachrichtigungen brauchen einen
Development Build (`npx expo run:android|ios` oder EAS) und eine EAS-`projectId`.
