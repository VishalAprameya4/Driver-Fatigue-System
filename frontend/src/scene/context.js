import { createContext, useContext } from 'react'
import { QUALITY } from './quality'

export const QualityContext = createContext(QUALITY.balanced)
export const useQ = () => useContext(QualityContext)
