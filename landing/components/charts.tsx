'use client';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, XAxis, YAxis, Tooltip } from 'recharts';

const data = [12,19,15,27,22,32,29,40,34,48,43,56].map((value,i)=>({day:String(i+1),value:value*10}));

export function ChartVisual({compact=false,reduced=false}:{compact?:boolean;reduced?:boolean}) {
  return <ResponsiveContainer width="100%" height={compact?90:160}><AreaChart data={data}>
    {!compact && <><CartesianGrid vertical={false} stroke="#28312b"/><XAxis dataKey="day" stroke="#89938c" fontSize={10}/><YAxis stroke="#89938c" fontSize={10}/><Tooltip contentStyle={{background:'#161b18',border:'1px solid #303b33'}}/></>}
    <Area dataKey="value" stroke="#36e58c" fill="#193c2a" strokeWidth={2} isAnimationActive={!compact&&!reduced}/>
  </AreaChart></ResponsiveContainer>;
}
