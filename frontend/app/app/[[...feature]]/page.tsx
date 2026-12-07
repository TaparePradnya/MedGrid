import Workspace from '../../workspace'
import {notFound} from 'next/navigation'
export default async function Page({params}:{params:Promise<{feature?:string[]}>}){const path=(await params).feature||[];if(path.length>1||path.length&&!['inventory','forecasts','expiry','transfers','procurement','network','simulation','alerts','admin'].includes(path[0]))notFound();return <Workspace feature={path[0]||'dashboard'}/>}
