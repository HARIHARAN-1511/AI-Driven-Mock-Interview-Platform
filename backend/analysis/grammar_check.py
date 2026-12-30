try:
    from language_tool_python import LanguageToolPublicAPI as LanguageTool
except ImportError:
    from language_tool_python import LanguageTool

import os
from typing import List, Dict

class GrammarChecker:
    def __init__(self):
        # GRAMMAR_CHECK=off keeps answer text from being sent to languagetool.org.
        if (os.getenv("GRAMMAR_CHECK") or "public").strip().lower() == "off":
            self.tool = None
            print("[GrammarChecker] Disabled by GRAMMAR_CHECK=off")
            return
        try:
            # Use Public API to avoid downloading 200MB Java zip binary / 153B download errors
            self.tool = LanguageTool('en-US')
            print("[GrammarChecker] [OK] LanguageTool API initialized")
        except Exception:
            self.tool = None
            print("[GrammarChecker] [OK] LanguageTool unavailable; grammar will not be checked")

    def check_text(self, text: str) -> Dict:
        try:
            error_details = []
            total_errors = 0

            # Get grammar and spelling errors if tool is loaded
            if self.tool:
                matches = self.tool.check(text)
                for match in matches:
                    error_details.append({
                        'sentence': text[match.offset:match.offset + match.error_length],
                        'error': match.message,
                        'suggestions': match.replacements
                    })
                    total_errors += 1

            # Check for common filler words
            filler_words = ['um', 'uh', 'like', 'you know', 'so', 'actually', 'basically', 'literally']
            for word in filler_words:
                if word in text.lower():
                    error_details.append({
                        'sentence': text,
                        'error': f"Filler word detected: {word}",
                        'suggestions': ["Consider removing filler words for more professional communication"]
                    })
                    total_errors += 1

            return {
                'total_errors': total_errors,
                'errors': error_details,
                'checked': self.tool is not None
            }
        except Exception as e:
            print(f"Error checking grammar: {e}")
            return {
                'total_errors': 0,
                'errors': [],
                'checked': False,
                'error': str(e)
            }

    def close(self):
        if self.tool:
            self.tool.close() 