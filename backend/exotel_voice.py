"""Configuration for Exotel's outbound number-to-flow Voice API."""

from dataclasses import dataclass
import re


REGIONS = {
    "mumbai": "api.in.exotel.com",
    "singapore": "api.exotel.com",
}
TRIAL_SMS_BODY = "This is a test message powered by Exotel. Report abuse to +91808891888 -Exotel"
GPS_MAP_URL = "https://maps.google.com/?q="
GPS_SMS_VARIABLE = "{#var#}"


def normalize_exophone(number: str) -> str:
    return re.sub(r"[\s().-]", "", number)


@dataclass(frozen=True)
class ExotelVoice:
    account_sid: str = ""
    api_key: str = ""
    api_token: str = ""
    from_number: str = ""
    region: str = "mumbai"
    flow_id: str = ""
    test_flow_id: str = ""
    sms_trial: str = "off"
    sms_sender: str = ""
    sms_entity_id: str = ""
    sms_template_id: str = ""
    sms_body: str = ""

    def validate(self) -> None:
        if self.region not in REGIONS:
            raise ValueError("Choose the Exotel region shown in your account.")
        if self.account_sid and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]*", self.account_sid):
            raise ValueError("Enter the Exotel account SID from API Settings.")
        if self.from_number and not re.fullmatch(r"\+?[0-9]{8,15}", normalize_exophone(self.from_number)):
            raise ValueError("Enter the ExoPhone number from your Exotel dashboard.")
        if any(value and not re.fullmatch(r"[0-9]+", value) for value in (self.flow_id, self.test_flow_id)):
            raise ValueError("Enter the numeric App Bazaar flow IDs.")
        if self.flow_id and self.flow_id == self.test_flow_id:
            raise ValueError("Use different Exotel flows for live SOS and test calls.")
        if self.sms_trial not in ("on", "off"):
            raise ValueError("Choose whether to send the Exotel trial SMS on tests.")
        if self.sms_sender and not re.fullmatch(r"[A-Za-z0-9]{3,12}", self.sms_sender):
            raise ValueError("Enter the approved Exotel SMS sender ID.")
        if any(value and not re.fullmatch(r"[0-9]+", value) for value in (self.sms_entity_id, self.sms_template_id)):
            raise ValueError("Enter numeric DLT entity and template IDs for live SMS.")
        if len(self.sms_body) > 2000:
            raise ValueError("Exotel SMS text must be 2,000 characters or less.")

    def ready(self, *, is_test: bool) -> bool:
        if not all((self.account_sid, self.api_key, self.api_token, self.from_number,
                    self.test_flow_id if is_test else self.flow_id)):
            return False
        try:
            self.validate()
        except ValueError:
            return False
        return True

    def sms_ready(self, *, is_test: bool) -> bool:
        if not all((self.account_sid, self.api_key, self.api_token)):
            return False
        try:
            self.validate()
        except ValueError:
            return False
        if is_test:
            return self.sms_trial == "on"
        if GPS_SMS_VARIABLE in self.sms_body and (
            not self.sms_uses_gps or self.sms_body.count(GPS_SMS_VARIABLE) != 1
        ):
            return False
        return all((self.sms_sender, self.sms_entity_id, self.sms_template_id, self.sms_body))

    @property
    def sms_uses_gps(self) -> bool:
        return GPS_MAP_URL + GPS_SMS_VARIABLE in self.sms_body

    def request(self, recipient: str, *, is_test: bool) -> tuple[str, dict, tuple[str, str]]:
        api_host = REGIONS[self.region]
        flow_id = self.test_flow_id if is_test else self.flow_id
        return (
            f"https://{api_host}/v1/Accounts/{self.account_sid}/Calls/connect.json",
            {
                "From": recipient,
                "CallerId": normalize_exophone(self.from_number),
                "Url": f"http://my.exotel.com/{self.account_sid}/exoml/start_voice/{flow_id}",
                "CallType": "trans",
            },
            (self.api_key, self.api_token),
        )

    def sms_request(
        self, recipient: str, *, is_test: bool, gps_query: str = ""
    ) -> tuple[str, dict, tuple[str, str]]:
        data = {"To": recipient}
        if is_test:
            data.update(From="EXOSMS", Body=TRIAL_SMS_BODY)
        else:
            body = self.sms_body
            if self.sms_uses_gps:
                if not gps_query:
                    raise ValueError("A current GPS fix is required for this SMS template.")
                body = body.replace(GPS_MAP_URL + GPS_SMS_VARIABLE, GPS_MAP_URL + gps_query, 1)
            data.update(
                From=self.sms_sender,
                Body=body,
                DltEntityId=self.sms_entity_id,
                DltTemplateId=self.sms_template_id,
            )
        return (
            f"https://{REGIONS[self.region]}/v1/Accounts/{self.account_sid}/Sms/send.json",
            data,
            (self.api_key, self.api_token),
        )
