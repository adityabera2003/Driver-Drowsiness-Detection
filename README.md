# SafeDrive - Driver Drowsiness Detection System

<div align="center">

## SafeDrive

**A hybrid real-time driver fatigue detection system using computer vision, wearable sensor data, and mobile alerts.**

![React Native](https://img.shields.io/badge/React_Native-Expo-61DAFB?style=for-the-badge&logo=react&logoColor=111)
![Flask](https://img.shields.io/badge/Backend-Flask-000000?style=for-the-badge&logo=flask)
![TensorFlow Lite](https://img.shields.io/badge/AI-TensorFlow_Lite-FF6F00?style=for-the-badge&logo=tensorflow&logoColor=white)
![ESP32](https://img.shields.io/badge/Hardware-ESP32-3C3C3C?style=for-the-badge)
![Firebase](https://img.shields.io/badge/Database-Firebase-FFCA28?style=for-the-badge&logo=firebase&logoColor=111)

</div>

---

## 📌 Project Description

SafeDrive is a final year engineering project designed to improve road safety by detecting early signs of driver drowsiness in real time. The system combines computer vision from a mobile camera with physiological and pressure sensor readings from wearable hardware.

The mobile application monitors facial indicators such as eye closure and yawning, while the ESP32-based sensor module collects readings from an FSR sensor and physiological sensors such as heart rate and SpO2. These signals are evaluated using a weighted scoring approach to determine whether the driver is alert, fatigued, or drowsy. When risk is detected, the system generates alerts and records monitoring history for review.

## ✨ Key Features

| Feature | Description |
| --- | --- |
| Real-time face detection | Uses the mobile camera to continuously monitor the driver's face. |
| Eye closure detection | Detects prolonged eye closure as a visual fatigue indicator. |
| Yawn detection | Identifies yawning patterns associated with drowsiness. |
| TensorFlow Lite prediction | Runs an on-device drowsiness model for mobile-friendly inference. |
| Heart rate monitoring | Tracks heart rate readings from wearable sensor hardware. |
| SpO2 monitoring | Monitors blood oxygen saturation as a physiological signal. |
| FSR sensor monitoring | Uses pressure sensor readings to detect grip or posture-related fatigue cues. |
| Bluetooth communication | Connects the mobile app with the ESP32 sensor module through BLE. |
| Driver dashboard | Provides a clean interface for live monitoring and status review. |
| Alert generation | Triggers alerts when the combined fatigue score crosses risk thresholds. |
| History tracking | Stores previous monitoring sessions and driver status history. |
| User authentication | Supports secure driver login and registration workflows. |

## 🏗️ System Architecture

![Architecture](docs/architecture.png)

The system follows a hybrid architecture:

1. The **React Native mobile app** captures camera frames and displays the driver dashboard.
2. The **TensorFlow Lite model** and computer vision pipeline analyze facial fatigue indicators.
3. The **ESP32 sensor module** collects FSR, heart rate, and SpO2 readings.
4. The mobile app receives hardware readings over **Bluetooth Low Energy**.
5. A **weighted scoring algorithm** combines visual and physiological indicators.
6. The **Flask REST API** handles backend services, authentication, and application data.
7. **Firebase** supports cloud database functionality for project data workflows.
8. The backend can be deployed using **Render**.

## 🧰 Technology Stack

| Layer | Technologies |
| --- | --- |
| Mobile Frontend | React Native, Expo, TypeScript |
| Backend API | Python, Flask, Flask-CORS, Gunicorn |
| AI / ML | TensorFlow Lite |
| Computer Vision | OpenCV, mobile camera processing |
| Hardware | ESP32, FSR sensor, heart rate sensor, SpO2 sensor |
| Communication | Bluetooth Low Energy |
| Database | Firebase |
| Deployment | Render |
| Version Control | Git, GitHub |
| Embedded Programming | C++ / Arduino |

## 📁 Repository Structure

```text
SafeDrive-Driver-Drowsiness-Detection/
├── backend/
│   ├── app.py
│   ├── admin_views.py
│   └── requirements.txt
├── frontend/
│   ├── app/
│   ├── assets/
│   ├── components/
│   ├── hooks/
│   ├── lib/
│   ├── services/
│   └── package.json
├── IoT(ESP-32)/
│   └── FSR_BT/
│       └── FSR_BT.ino
├── render.yaml
└── README.md
```

## ⚙️ Installation Guide

### Prerequisites

Install the following tools before running the project:

| Requirement | Purpose |
| --- | --- |
| Python 3.10+ | Running the Flask backend |
| Node.js and npm | Running the Expo mobile app |
| Expo CLI / Expo Go | Mobile development and testing |
| Android Studio | Android emulator or native Android builds |
| Arduino IDE | Uploading code to ESP32 |
| ESP32 board package | ESP32 development support in Arduino IDE |
| Git | Cloning and version control |

### Clone the Repository

```bash
git clone https://github.com/<your-username>/<your-repository-name>.git
cd Driver-Drowsiness-Detection
```

## 🚀 Running Backend

Navigate to the backend directory:

```bash
cd backend
```

Create and activate a virtual environment:

```bash
python -m venv .venv
```

For Windows:

```bash
.venv\Scripts\activate
```

For macOS / Linux:

```bash
source .venv/bin/activate
```

Install dependencies:

```bash
pip install -r requirements.txt
```

Create a `.env` file in the `backend/` directory:

```env
SECRET_KEY=replace-with-a-secure-secret
JWT_EXPIRY_HOURS=24
OTP_DEBUG=false
```

Start the Flask API:

```bash
python app.py
```

Health check endpoint:

```text
GET /api/health
```

## 📱 Running Mobile App

Navigate to the frontend directory:

```bash
cd frontend
```

Install dependencies:

```bash
npm install
```

Start the Expo development server:

```bash
npm start
```

Run on Android:

```bash
npm run android
```

Run on web for UI checks:

```bash
npm run web
```

> Note: Camera, Bluetooth, and native sensor integrations should be tested on a physical Android device or a development build where required.

## 🔌 ESP32 Setup

The ESP32 firmware is located at:

```text
IoT(ESP-32)/FSR_BT/FSR_BT.ino
```

### Hardware Components

| Component | Purpose |
| --- | --- |
| ESP32 | Main microcontroller for sensor collection and BLE communication |
| FSR sensor | Detects pressure/grip changes |
| Heart rate sensor | Captures pulse-related physiological data |
| SpO2 sensor | Captures blood oxygen saturation readings |
| Jumper wires / breadboard | Circuit assembly and prototyping |

### Upload Steps

1. Open `IoT(ESP-32)/FSR_BT/FSR_BT.ino` in Arduino IDE.
2. Install the ESP32 board package in Arduino IDE.
3. Select the correct ESP32 board and COM port.
4. Connect the FSR sensor to the configured analog pin.
5. Upload the sketch to the ESP32.
6. Open the Serial Monitor at `115200` baud.
7. Pair or scan for the BLE device named `SafeDrive` from the mobile app.

## 🖼️ Screenshots

| Dashboard | Monitoring |
| --- | --- |
| ![Dashboard](docs/dashboard.png) | ![Monitoring](docs/monitoring.png) |

| History | Alerts |
| --- | --- |
| ![History](docs/history.png) | ![Alerts](docs/alerts.png) |

## 🔮 Future Enhancements

- Improve model robustness across different lighting conditions and camera angles.
- Add personalized fatigue thresholds based on driver behavior over time.
- Integrate GPS-based trip analytics and route context.
- Add emergency contact notification for severe drowsiness events.
- Improve cloud synchronization and admin analytics.
- Build a dedicated hardware enclosure for wearable or steering-mounted deployment.
- Add multilingual voice alerts for broader accessibility.
- Expand testing with more real-world driving scenarios.

## 👥 Contributors

| Name | Role |
| --- | --- |
| <Your Name> | Project Developer |
| <Guide / Mentor Name> | Project Guide |

## 📄 License

This project is created for academic and portfolio purposes. Add a `LICENSE` file before using, distributing, or modifying the project outside its academic context.

## 🙏 Acknowledgements

- Department faculty and project guide for technical guidance and review.
- Open-source communities behind React Native, Expo, Flask, TensorFlow Lite, OpenCV, Firebase, and ESP32.
- Public documentation and developer resources used during design, development, and testing.
- Road safety research and driver assistance systems that inspired this project direction.
