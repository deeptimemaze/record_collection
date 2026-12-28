/* light or dark chosen in the app (tap the Japanese page title); nothing saved means follow the phone */
try{const t=localStorage.getItem('crateTheme');if(t=='light'||t=='dark')document.documentElement.dataset.theme=t}catch(e){}
