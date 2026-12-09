import { useSyncExternalStore } from "react";
import { DEFAULT_AUDIO, gameAudio, type AudioPreferences } from "./game-audio";

export function AudioSettings() {
  const prefs=useSyncExternalStore(gameAudio.subscribe,gameAudio.getPreferences,()=>DEFAULT_AUDIO);
  const slider=(key:"master"|"table"|"cards"|"chips"|"interface"|"result",label:string)=><label className="audio-volume">
    <span>{label}</span><input type="range" min={0} max={100} step={5} aria-label={label} value={Math.round(prefs[key]*100)}
      onChange={event=>gameAudio.update({[key]:Number(event.target.value)/100})}/><output>{Math.round(prefs[key]*100)}%</output>
  </label>;
  const toggle=(key:"enabled"|"turn"|"haptic",label:string)=><label className="audio-switch">
    <span>{label}</span><input type="checkbox" checked={prefs[key]} onChange={event=>{
      const patch:Partial<AudioPreferences>={[key]:event.target.checked};
      gameAudio.update(patch);
      if(key==="enabled"&&event.target.checked)void gameAudio.unlock().then(()=>gameAudio.feedback("settings"));
      else gameAudio.feedback("settings");
    }}/></label>;
  return <details className="audio-settings">
    <summary>音效與震動 <small>{prefs.enabled?"開啟":"關閉"}</small></summary>
    <div className="audio-settings-content">
      {toggle("enabled","遊戲音效")}
      {slider("master","總音量")}{slider("table","牌桌音量")}
      {toggle("turn","輪到你提示")}{toggle("haptic","觸覺回饋")}
      <details className="audio-advanced"><summary>個別音量</summary>
        {slider("cards","卡牌")}{slider("chips","籌碼")}{slider("interface","介面")}{slider("result","賽果")}
      </details>
      <button type="button" onClick={()=>gameAudio.defaults()}>恢復預設</button>
    </div>
  </details>;
}
