import type { Locale } from '../common/i18n/locale';

export interface BotCopy {
  openSite: string;
  greetingLead: string;
  siteLoginHint: (label: string, minutes: number) => string;
  loginTitle: string;
  loginBody: (device: string) => string;
  unknownBrowser: string;
  unknownSystem: string;
  unknownDevice: string;
  confirmed: string;
  cancelled: string;
  expired: string;
  invalid: string;
  alreadyUsed: string;
  confirmButton: string;
  cancelButton: string;
  startCommand: string;
  shortDescription: string;
  description: string;
  termsName: string;
  privacyName: string;
  confirmConsent: (terms: string, privacy: string) => string;
  visitConsent: (terms: string, privacy: string) => string;
}

const NBSP = ' ';

export const BOT_COPY: Record<Locale, BotCopy> = {
  en: {
    openSite: 'Open Fonqo',
    greetingLead: "Hi! I'm the Fonqo bot.",
    siteLoginHint: (label, minutes) =>
      `Tap “${label}” and we'll sign you in on the website right away. The link is valid for ${minutes} minutes.`,
    loginTitle: 'Signing in to Fonqo?',
    loginBody: (device) =>
      `Sign-in request from: <b>${device}</b>. Confirm only if this is you and you can see the Fonqo sign-in window right now.`,
    unknownBrowser: 'unknown browser',
    unknownSystem: 'unknown system',
    unknownDevice: 'unknown device',
    confirmed: 'Confirmed. Go back to the website to finish signing in.',
    cancelled: "Sign-in cancelled. If this wasn't you, there's nothing else to do.",
    expired: 'The time to confirm has run out. Go back to the website and try again.',
    invalid: 'This link is no longer valid. Go back to the website and start signing in again.',
    alreadyUsed: 'This link has already been used.',
    confirmButton: 'Confirm sign-in',
    cancelButton: 'Cancel',
    startCommand: 'Sign in to Fonqo',
    shortDescription: 'Sign in to the Fonqo website in one tap.',
    description: 'Press Start and I will sign you in to the Fonqo website. No passwords: you confirm every sign-in here in Telegram.',
    termsName: 'Terms of use',
    privacyName: 'Privacy policy',
    confirmConsent: (terms, privacy) => `By confirming the sign-in, you agree to the ${terms} and the ${privacy}.`,
    visitConsent: (terms, privacy) => `By opening the website, you agree to the ${terms} and the ${privacy}.`,
  },
  uk: {
    openSite: 'Відкрити Fonqo',
    greetingLead: 'Привіт! Я бот Fonqo.',
    siteLoginHint: (label, minutes) =>
      `Натисніть «${label}» – ми одразу виконаємо вхід у ваш акаунт на сайті. Посилання дійсне ${minutes} хвилин.`,
    loginTitle: 'Ви входите в Fonqo?',
    loginBody: (device) =>
      `Запит на вхід із пристрою: <b>${device}</b>. Підтверджуйте, лише якщо це ви і ви зараз бачите вікно входу на сайті Fonqo.`,
    unknownBrowser: 'невідомий браузер',
    unknownSystem: 'невідома система',
    unknownDevice: 'невідомий пристрій',
    confirmed: 'Підтвердження прийнято. Поверніться на сайт, щоб завершити вхід.',
    cancelled: 'Вхід скасовано. Якщо це були не ви, нічого робити не потрібно.',
    expired: 'Час на підтвердження минув. Поверніться на сайт і спробуйте ще раз.',
    invalid: 'Це посилання вже не діє. Поверніться на сайт і почніть вхід заново.',
    alreadyUsed: 'Це посилання вже використано.',
    confirmButton: 'Підтвердити вхід',
    cancelButton: 'Скасувати',
    startCommand: 'Увійти в Fonqo',
    shortDescription: 'Вхід на сайт Fonqo одним дотиком.',
    description: 'Натисніть «Start», і я виконаю вхід на сайт Fonqo. Без паролів: кожен вхід ви підтверджуєте тут, у Telegram.',
    termsName: 'Умовами користування',
    privacyName: 'Політикою конфіденційності',
    confirmConsent: (terms, privacy) => `Підтверджуючи вхід, ви погоджуєтеся з ${terms} та ${privacy}.`,
    visitConsent: (terms, privacy) => `Переходячи на сайт, ви погоджуєтеся з ${terms} та ${privacy}.`,
  },
  de: {
    openSite: 'Fonqo öffnen',
    greetingLead: 'Hallo! Ich bin der Fonqo-Bot.',
    siteLoginHint: (label, minutes) =>
      `Tippen Sie auf „${label}“ – wir melden Sie sofort auf der Website an. Der Link ist ${minutes} Minuten gültig.`,
    loginTitle: 'Melden Sie sich bei Fonqo an?',
    loginBody: (device) =>
      `Anmeldeanfrage von: <b>${device}</b>. Bestätigen Sie nur, wenn Sie das sind und gerade das Anmeldefenster von Fonqo sehen.`,
    unknownBrowser: 'unbekannter Browser',
    unknownSystem: 'unbekanntes System',
    unknownDevice: 'unbekanntes Gerät',
    confirmed: 'Bestätigt. Kehren Sie zur Website zurück, um die Anmeldung abzuschließen.',
    cancelled: 'Anmeldung abgebrochen. Wenn Sie das nicht waren, müssen Sie nichts weiter tun.',
    expired: 'Die Zeit für die Bestätigung ist abgelaufen. Kehren Sie zur Website zurück und versuchen Sie es erneut.',
    invalid: 'Dieser Link ist nicht mehr gültig. Kehren Sie zur Website zurück und starten Sie die Anmeldung neu.',
    alreadyUsed: 'Dieser Link wurde bereits verwendet.',
    confirmButton: 'Anmeldung bestätigen',
    cancelButton: 'Abbrechen',
    startCommand: 'Bei Fonqo anmelden',
    shortDescription: 'Mit einem Tippen bei Fonqo anmelden.',
    description: 'Tippen Sie auf „Start“, und ich melde Sie auf der Fonqo-Website an. Ohne Passwörter: Jede Anmeldung bestätigen Sie hier in Telegram.',
    termsName: 'Nutzungsbedingungen',
    privacyName: 'Datenschutzerklärung',
    confirmConsent: (terms, privacy) => `Mit der Bestätigung stimmen Sie den ${terms} und der ${privacy} zu.`,
    visitConsent: (terms, privacy) => `Mit dem Öffnen der Website stimmen Sie den ${terms} und der ${privacy} zu.`,
  },
  fr: {
    openSite: 'Ouvrir Fonqo',
    greetingLead: `Bonjour${NBSP}! Je suis le bot Fonqo.`,
    siteLoginHint: (label, minutes) =>
      `Touchez «${NBSP}${label}${NBSP}» et nous vous connecterons tout de suite sur le site. Le lien est valable ${minutes}${NBSP}minutes.`,
    loginTitle: `Vous vous connectez à Fonqo${NBSP}?`,
    loginBody: (device) =>
      `Demande de connexion depuis${NBSP}: <b>${device}</b>. Ne confirmez que si c’est bien vous et que vous voyez en ce moment la fenêtre de connexion Fonqo.`,
    unknownBrowser: 'navigateur inconnu',
    unknownSystem: 'système inconnu',
    unknownDevice: 'appareil inconnu',
    confirmed: 'C’est confirmé. Revenez sur le site pour terminer la connexion.',
    cancelled: 'Connexion annulée. Si ce n’était pas vous, vous n’avez rien à faire.',
    expired: 'Le délai de confirmation est dépassé. Revenez sur le site et réessayez.',
    invalid: 'Ce lien n’est plus valable. Revenez sur le site et recommencez la connexion.',
    alreadyUsed: 'Ce lien a déjà été utilisé.',
    confirmButton: 'Confirmer la connexion',
    cancelButton: 'Annuler',
    startCommand: 'Se connecter à Fonqo',
    shortDescription: 'Connexion au site Fonqo en un geste.',
    description: `Touchez «${NBSP}Start${NBSP}» et je vous connecterai au site Fonqo. Sans mot de passe${NBSP}: vous confirmez chaque connexion ici, dans Telegram.`,
    termsName: 'Conditions d’utilisation',
    privacyName: 'Politique de confidentialité',
    confirmConsent: (terms, privacy) => `En confirmant la connexion, vous acceptez les ${terms} et la ${privacy}.`,
    visitConsent: (terms, privacy) => `En ouvrant le site, vous acceptez les ${terms} et la ${privacy}.`,
  },
  it: {
    openSite: 'Apri Fonqo',
    greetingLead: 'Ciao! Sono il bot di Fonqo.',
    siteLoginHint: (label, minutes) =>
      `Tocca «${label}» e ti faremo accedere subito al sito. Il link è valido per ${minutes} minuti.`,
    loginTitle: 'Stai accedendo a Fonqo?',
    loginBody: (device) =>
      `Richiesta di accesso da: <b>${device}</b>. Conferma solo se sei tu e se in questo momento vedi la finestra di accesso di Fonqo.`,
    unknownBrowser: 'browser sconosciuto',
    unknownSystem: 'sistema sconosciuto',
    unknownDevice: 'dispositivo sconosciuto',
    confirmed: 'Confermato. Torna sul sito per completare l’accesso.',
    cancelled: 'Accesso annullato. Se non sei stato tu, non devi fare nulla.',
    expired: 'Il tempo per confermare è scaduto. Torna sul sito e riprova.',
    invalid: 'Questo link non è più valido. Torna sul sito e ricomincia l’accesso.',
    alreadyUsed: 'Questo link è già stato usato.',
    confirmButton: 'Conferma l’accesso',
    cancelButton: 'Annulla',
    startCommand: 'Accedi a Fonqo',
    shortDescription: 'Accedi al sito Fonqo con un tocco.',
    description: 'Tocca «Start» e ti farò accedere al sito Fonqo. Niente password: confermi ogni accesso qui, su Telegram.',
    termsName: 'Condizioni d’uso',
    privacyName: 'Informativa sulla privacy',
    confirmConsent: (terms, privacy) => `Confermando l’accesso, accetti le ${terms} e l’${privacy}.`,
    visitConsent: (terms, privacy) => `Aprendo il sito, accetti le ${terms} e l’${privacy}.`,
  },
  es: {
    openSite: 'Abrir Fonqo',
    greetingLead: '¡Hola! Soy el bot de Fonqo.',
    siteLoginHint: (label, minutes) =>
      `Toca «${label}» y te iniciaremos sesión en la web al instante. El enlace es válido durante ${minutes} minutos.`,
    loginTitle: '¿Estás iniciando sesión en Fonqo?',
    loginBody: (device) =>
      `Solicitud de inicio de sesión desde: <b>${device}</b>. Confirma solo si eres tú y ahora mismo ves la ventana de inicio de sesión de Fonqo.`,
    unknownBrowser: 'navegador desconocido',
    unknownSystem: 'sistema desconocido',
    unknownDevice: 'dispositivo desconocido',
    confirmed: 'Confirmado. Vuelve a la web para terminar de iniciar sesión.',
    cancelled: 'Inicio de sesión cancelado. Si no has sido tú, no tienes que hacer nada.',
    expired: 'Se ha agotado el tiempo para confirmar. Vuelve a la web e inténtalo de nuevo.',
    invalid: 'Este enlace ya no es válido. Vuelve a la web y empieza de nuevo el inicio de sesión.',
    alreadyUsed: 'Este enlace ya se ha usado.',
    confirmButton: 'Confirmar inicio de sesión',
    cancelButton: 'Cancelar',
    startCommand: 'Iniciar sesión en Fonqo',
    shortDescription: 'Inicia sesión en la web de Fonqo con un toque.',
    description: 'Toca «Start» y te iniciaré sesión en la web de Fonqo. Sin contraseñas: confirmas cada inicio de sesión aquí, en Telegram.',
    termsName: 'Condiciones de uso',
    privacyName: 'Política de privacidad',
    confirmConsent: (terms, privacy) => `Al confirmar el inicio de sesión, aceptas las ${terms} y la ${privacy}.`,
    visitConsent: (terms, privacy) => `Al abrir la web, aceptas las ${terms} y la ${privacy}.`,
  },
  sv: {
    openSite: 'Öppna Fonqo',
    greetingLead: 'Hej! Jag är Fonqo-boten.',
    siteLoginHint: (label, minutes) =>
      `Tryck på ”${label}” så loggar vi in dig på webbplatsen direkt. Länken gäller i ${minutes} minuter.`,
    loginTitle: 'Loggar du in på Fonqo?',
    loginBody: (device) =>
      `Inloggningsförfrågan från: <b>${device}</b>. Bekräfta bara om det är du och du ser Fonqos inloggningsfönster just nu.`,
    unknownBrowser: 'okänd webbläsare',
    unknownSystem: 'okänt system',
    unknownDevice: 'okänd enhet',
    confirmed: 'Bekräftat. Gå tillbaka till webbplatsen för att slutföra inloggningen.',
    cancelled: 'Inloggningen avbröts. Om det inte var du behöver du inte göra något.',
    expired: 'Tiden för att bekräfta har gått ut. Gå tillbaka till webbplatsen och försök igen.',
    invalid: 'Den här länken gäller inte längre. Gå tillbaka till webbplatsen och börja logga in igen.',
    alreadyUsed: 'Den här länken har redan använts.',
    confirmButton: 'Bekräfta inloggning',
    cancelButton: 'Avbryt',
    startCommand: 'Logga in på Fonqo',
    shortDescription: 'Logga in på Fonqo med ett tryck.',
    description: 'Tryck på ”Start” så loggar jag in dig på Fonqos webbplats. Inga lösenord: du bekräftar varje inloggning här i Telegram.',
    termsName: 'användarvillkoren',
    privacyName: 'integritetspolicyn',
    confirmConsent: (terms, privacy) => `Genom att bekräfta inloggningen godkänner du ${terms} och ${privacy}.`,
    visitConsent: (terms, privacy) => `Genom att öppna webbplatsen godkänner du ${terms} och ${privacy}.`,
  },
  no: {
    openSite: 'Åpne Fonqo',
    greetingLead: 'Hei! Jeg er Fonqo-boten.',
    siteLoginHint: (label, minutes) =>
      `Trykk på «${label}», så logger vi deg inn på nettsiden med en gang. Lenken er gyldig i ${minutes} minutter.`,
    loginTitle: 'Logger du inn på Fonqo?',
    loginBody: (device) =>
      `Innloggingsforespørsel fra: <b>${device}</b>. Bekreft bare hvis det er deg og du ser Fonqos innloggingsvindu akkurat nå.`,
    unknownBrowser: 'ukjent nettleser',
    unknownSystem: 'ukjent system',
    unknownDevice: 'ukjent enhet',
    confirmed: 'Bekreftet. Gå tilbake til nettsiden for å fullføre innloggingen.',
    cancelled: 'Innloggingen ble avbrutt. Hvis det ikke var deg, trenger du ikke gjøre noe.',
    expired: 'Tiden for å bekrefte har gått ut. Gå tilbake til nettsiden og prøv igjen.',
    invalid: 'Denne lenken er ikke lenger gyldig. Gå tilbake til nettsiden og start innloggingen på nytt.',
    alreadyUsed: 'Denne lenken er allerede brukt.',
    confirmButton: 'Bekreft innlogging',
    cancelButton: 'Avbryt',
    startCommand: 'Logg inn på Fonqo',
    shortDescription: 'Logg inn på Fonqo med ett trykk.',
    description: 'Trykk på «Start», så logger jeg deg inn på Fonqos nettside. Ingen passord: du bekrefter hver innlogging her i Telegram.',
    termsName: 'vilkårene for bruk',
    privacyName: 'personvernerklæringen',
    confirmConsent: (terms, privacy) => `Ved å bekrefte innloggingen godtar du ${terms} og ${privacy}.`,
    visitConsent: (terms, privacy) => `Ved å åpne nettsiden godtar du ${terms} og ${privacy}.`,
  },
  da: {
    openSite: 'Åbn Fonqo',
    greetingLead: 'Hej! Jeg er Fonqo-botten.',
    siteLoginHint: (label, minutes) =>
      `Tryk på »${label}«, så logger vi dig ind på hjemmesiden med det samme. Linket er gyldigt i ${minutes} minutter.`,
    loginTitle: 'Logger du ind på Fonqo?',
    loginBody: (device) =>
      `Loginanmodning fra: <b>${device}</b>. Bekræft kun, hvis det er dig, og du lige nu kan se Fonqos loginvindue.`,
    unknownBrowser: 'ukendt browser',
    unknownSystem: 'ukendt system',
    unknownDevice: 'ukendt enhed',
    confirmed: 'Bekræftet. Gå tilbage til hjemmesiden for at afslutte login.',
    cancelled: 'Login annulleret. Hvis det ikke var dig, behøver du ikke gøre noget.',
    expired: 'Tiden til at bekræfte er udløbet. Gå tilbage til hjemmesiden, og prøv igen.',
    invalid: 'Dette link er ikke længere gyldigt. Gå tilbage til hjemmesiden, og start login forfra.',
    alreadyUsed: 'Dette link er allerede brugt.',
    confirmButton: 'Bekræft login',
    cancelButton: 'Annuller',
    startCommand: 'Log ind på Fonqo',
    shortDescription: 'Log ind på Fonqo med ét tryk.',
    description: 'Tryk på »Start«, så logger jeg dig ind på Fonqos hjemmeside. Ingen adgangskoder: du bekræfter hvert login her i Telegram.',
    termsName: 'brugsvilkårene',
    privacyName: 'privatlivspolitikken',
    confirmConsent: (terms, privacy) => `Ved at bekræfte login accepterer du ${terms} og ${privacy}.`,
    visitConsent: (terms, privacy) => `Ved at åbne hjemmesiden accepterer du ${terms} og ${privacy}.`,
  },
  nl: {
    openSite: 'Open Fonqo',
    greetingLead: 'Hoi! Ik ben de Fonqo-bot.',
    siteLoginHint: (label, minutes) =>
      `Tik op ‘${label}’ en we loggen je meteen in op de website. De link is ${minutes} minuten geldig.`,
    loginTitle: 'Log je in bij Fonqo?',
    loginBody: (device) =>
      `Inlogverzoek vanaf: <b>${device}</b>. Bevestig alleen als jij dit bent en je nu het inlogvenster van Fonqo ziet.`,
    unknownBrowser: 'onbekende browser',
    unknownSystem: 'onbekend systeem',
    unknownDevice: 'onbekend apparaat',
    confirmed: 'Bevestigd. Ga terug naar de website om het inloggen af te ronden.',
    cancelled: 'Inloggen geannuleerd. Was jij dit niet? Dan hoef je niets te doen.',
    expired: 'De tijd om te bevestigen is verlopen. Ga terug naar de website en probeer het opnieuw.',
    invalid: 'Deze link is niet meer geldig. Ga terug naar de website en begin opnieuw met inloggen.',
    alreadyUsed: 'Deze link is al gebruikt.',
    confirmButton: 'Inloggen bevestigen',
    cancelButton: 'Annuleren',
    startCommand: 'Inloggen bij Fonqo',
    shortDescription: 'Log met één tik in bij Fonqo.',
    description: 'Tik op ‘Start’ en ik log je in op de website van Fonqo. Geen wachtwoorden: je bevestigt elke login hier in Telegram.',
    termsName: 'gebruiksvoorwaarden',
    privacyName: 'privacybeleid',
    confirmConsent: (terms, privacy) => `Door het inloggen te bevestigen, ga je akkoord met de ${terms} en het ${privacy}.`,
    visitConsent: (terms, privacy) => `Door de website te openen, ga je akkoord met de ${terms} en het ${privacy}.`,
  },
};
