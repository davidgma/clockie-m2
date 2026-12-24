console.log("Starting service_worker...");

function setIcon() {
    const now = new Date();
    const minute = now.getMinutes().toString();

     if (minute.length == 2)
      chrome.action.setIcon({ path: "./N" + minute.substring(1) + ".png" });
     else
      chrome.action.setIcon({ path: "./N" + minute.substring(0) + ".png" });
    
}
setIcon();

// Called when the user clicks on the browser action.
chrome.action.onClicked.addListener((tab) => {
   chrome.scripting.executeScript(
    {
      target: {tabId: tab.id},
      files: ['content_script.js'],
    },
    (results) => { });
});

// calculate next whole minute
const now = new Date();
const currentMinute = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes());

chrome.alarms.create("initial", { when: currentMinute.valueOf() + (1000 * 60) });
chrome.alarms.create("next", { periodInMinutes: 1 });


chrome.alarms.onAlarm.addListener(() => {
    setIcon();
    chrome.alarms.create("next", { periodInMinutes: 1 });
    chrome.alarms.onAlarm.addListener(() => {
        setIcon();
    });
});
   




