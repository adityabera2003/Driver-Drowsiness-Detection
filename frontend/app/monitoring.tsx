<<<<<<< HEAD
import { Href, Redirect } from "expo-router";

const monitorRoute = "/monitor" as Href;

export default function MonitoringRedirect() {
  return <Redirect href={monitorRoute} />;
}
=======
import React, { useEffect, useRef, useState } from "react";
import {
View,
Text,
StyleSheet,
Animated,
Vibration
} from "react-native";

import { CameraView, useCameraPermissions } from "expo-camera";
import { Stack } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";

export default function MonitoringScreen() {

const cameraRef = useRef(null);

const [permission, requestPermission] = useCameraPermissions();

const [status,setStatus] = useState("Initializing AI");
const [drowsy,setDrowsy] = useState(false);

const [eyeClosedTime,setEyeClosedTime] = useState(0);
const [yawning,setYawning] = useState(false);

const eyeClosedStart = useRef<number | null>(null);

const alertOpacity = useRef(new Animated.Value(0)).current;



/* ---------------- INITIALIZATION ---------------- */

useEffect(()=>{

initializeSystem();

},[]);


const initializeSystem = async ()=>{

await requestPermission();

loadModel();

startFrameProcessing();

};



/* ---------------- MODEL LOADING ---------------- */

const loadModel = async ()=>{

setTimeout(()=>{

setStatus("Monitoring Driver");

},2000);

};



/* ---------------- FRAME PROCESSING ---------------- */

const startFrameProcessing = ()=>{

setInterval(()=>{

/*
In real project these values come from
face landmark model (EAR + MAR)
*/

const EAR = Math.random() * 0.4;
const MAR = Math.random() * 1;

analyzeFace(EAR,MAR);

},200);

};



/* ---------------- FACE ANALYSIS ---------------- */

const analyzeFace = (EAR:number, MAR:number)=>{


/* -------- EYE CLOSURE DETECTION -------- */

if(EAR < 0.20){

if(eyeClosedStart.current === null){

eyeClosedStart.current = Date.now();

}

const duration = (Date.now() - eyeClosedStart.current)/1000;

setEyeClosedTime(duration);

if(duration > 5){

triggerAlert("Eyes closed for too long");

}

}else{

eyeClosedStart.current = null;

setEyeClosedTime(0);

}



/* -------- YAWNING DETECTION -------- */

if(MAR > 0.7){

setYawning(true);

triggerAlert("Yawning detected");

}else{

setYawning(false);

}

};



/* ---------------- ALERT SYSTEM ---------------- */

const triggerAlert = (reason:string)=>{

setDrowsy(true);

setStatus("Drowsiness Detected");

Vibration.vibrate(1000);

Animated.sequence([

Animated.timing(alertOpacity,{
toValue:1,
duration:300,
useNativeDriver:true
}),

Animated.timing(alertOpacity,{
toValue:0,
duration:300,
useNativeDriver:true
})

]).start();

setTimeout(()=>{

setDrowsy(false);

setStatus("Monitoring Driver");

},4000);

};



/* ---------------- PERMISSION HANDLING ---------------- */

if(!permission){

return <View style={styles.container}/>
}

if(!permission.granted){

return(
<View style={styles.container}>
<Text style={{color:"white"}}>Camera Permission Required</Text>
</View>
)

}



/* ---------------- UI ---------------- */

return(

<>

<Stack.Screen options={{headerShown:false}}/>

<View style={styles.container}>


{/* CAMERA PREVIEW */}

<CameraView
ref={cameraRef}
style={styles.camera}
facing="front"
/>



{/* FACE DETECTION BOX */}

<View style={styles.detectionBox}/>



{/* STATUS BAR */}

<View style={styles.statusBar}>

<Ionicons name="analytics-outline" size={20} color="#22d3ee"/>

<Text style={styles.statusText}>
{status}
</Text>

</View>



{/* ALERT PANEL */}

<Animated.View
style={[
styles.alertContainer,
{opacity:alertOpacity}
]}
>

<LinearGradient
colors={["#ef4444","#b91c1c"]}
style={styles.alertGradient}
>

<Ionicons name="warning-outline" size={32} color="white"/>

<Text style={styles.alertTitle}>
Driver Drowsiness Detected
</Text>

<Text style={styles.alertSubtitle}>
Eyes closed or yawning detected
Please take a break
</Text>

</LinearGradient>

</Animated.View>



{/* MONITORING INFO */}

<View style={styles.infoPanel}>

<Text style={styles.infoText}>
Eye Closed Time : {eyeClosedTime.toFixed(1)} sec
</Text>

<Text style={styles.infoText}>
Yawning : {yawning ? "YES" : "NO"}
</Text>

</View>


</View>

</>

)

}



/* ---------------- STYLES ---------------- */

const styles = StyleSheet.create({

container:{
flex:1,
backgroundColor:"#000"
},

camera:{
flex:1
},

detectionBox:{
position:"absolute",
top:"30%",
left:"25%",
width:200,
height:200,
borderWidth:2,
borderColor:"#22d3ee",
borderRadius:12
},

statusBar:{
position:"absolute",
top:60,
alignSelf:"center",
flexDirection:"row",
alignItems:"center",
backgroundColor:"rgba(0,0,0,0.6)",
paddingHorizontal:18,
paddingVertical:10,
borderRadius:20
},

statusText:{
color:"#22d3ee",
marginLeft:8,
fontSize:14
},

alertContainer:{
position:"absolute",
top:"35%",
alignSelf:"center"
},

alertGradient:{
padding:25,
borderRadius:18,
alignItems:"center",
width:280
},

alertTitle:{
color:"white",
fontSize:18,
fontWeight:"600",
marginTop:10
},

alertSubtitle:{
color:"#fecaca",
marginTop:6,
textAlign:"center"
},

infoPanel:{
position:"absolute",
bottom:60,
alignSelf:"center",
backgroundColor:"rgba(0,0,0,0.6)",
padding:15,
borderRadius:15
},

infoText:{
color:"#22d3ee",
fontSize:14
}

});
>>>>>>> 32e4a63ffff5b93534e86cb78b5b0ae424d44266
