import React from "react";
import { Box, Text } from "ink";

export function FileSuggestions({ files, selectedIndex }: { files: string[]; selectedIndex: number }) {
  if (files.length === 0) return null;

  return (
    <Box flexDirection="column">
      {files.map((file, i) => (
        <Text key={file} color={i === selectedIndex ? "cyan" : undefined} dimColor={i !== selectedIndex}>
          {i === selectedIndex ? "› " : "  "}@{file}
        </Text>
      ))}
    </Box>
  );
}
