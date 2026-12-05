import { meterCount } from "@/lib/journey-guide";
import css from "./journey.module.css";

export function JourneyMeter({value,max,label,valueText}: {
  value:number; max:number; label:string; valueText?:string;
}) {
  const {current,total,percent}=meterCount(value,max);
  return <div className={css.meter} role="progressbar" aria-label={label}
    aria-valuemin={0} aria-valuemax={total} aria-valuenow={current}
    aria-valuetext={valueText??`${current} of ${total}`}>
    <span style={{width:`${percent}%`}}/>
  </div>;
}
