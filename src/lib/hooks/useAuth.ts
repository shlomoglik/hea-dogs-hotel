import { onIdTokenChanged, type User } from 'firebase/auth';
import { useEffect,useState } from 'react';
import {clientAuth} from '../firebase';
export function useAuth(){
  const [state,setState]=useState<{user:User|null;loading:boolean;failed:boolean}>({user:null,loading:true,failed:false});
  useEffect(()=>{
    const failure=()=>setState({user:null,loading:false,failed:true});
    try{return onIdTokenChanged(clientAuth(),user=>setState({user,loading:false,failed:false}),failure);}
    catch {queueMicrotask(failure)}
  },[]);
  return state;
}
