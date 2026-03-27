import React, { useRef, useState } from "react";
import {
  View,
  TextInput,
  StyleSheet,
  Animated,
  Pressable,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

type AnimatedPasswordInputProps = {
  value: string;
  onChangeText: (value: string) => void;
};

export default function AnimatedPasswordInput({
  value,
  onChangeText,
}: AnimatedPasswordInputProps) {
  const [secure, setSecure] = useState(true);
  const scaleAnim = useRef(new Animated.Value(1)).current;

  const togglePassword = () => {
    Animated.sequence([
      Animated.timing(scaleAnim, {
        toValue: 0.8,
        duration: 120,
        useNativeDriver: true,
      }),
      Animated.timing(scaleAnim, {
        toValue: 1,
        duration: 120,
        useNativeDriver: true,
      }),
    ]).start();

    setSecure(!secure);
  };

  return (
    <View style={styles.container}>
      <Ionicons name="lock-closed-outline" size={20} color="#6ee7ff" />

      <TextInput
        style={styles.input}
        placeholder="Password"
        placeholderTextColor="#9ca3af"
        secureTextEntry={secure}
        value={value}
        onChangeText={onChangeText}
      />

      <Pressable onPress={togglePassword}>
        <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
          <Ionicons
            name={secure ? "eye-off-outline" : "eye-outline"}
            size={22}
            color="#6ee7ff"
          />
        </Animated.View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
    borderRadius: 30,
    paddingHorizontal: 18,
    height: 55,
    marginVertical: 12,
    borderWidth: 1,
    borderColor: "rgba(110,231,255,0.35)",
  },
  input: {
    flex: 1,
    marginHorizontal: 12,
    color: "#fff",
    fontSize: 16,
  },
});
