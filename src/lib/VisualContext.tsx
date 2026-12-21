import {createContext,useContext} from 'react';
import {defaults,type VisualPreferences} from './accessibility';
export const VisualContext=createContext<VisualPreferences>(defaults);
export const useVisual=()=>useContext(VisualContext);
