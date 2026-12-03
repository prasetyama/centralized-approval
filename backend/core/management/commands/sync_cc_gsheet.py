from django.core.management.base import BaseCommand, CommandError

from core.gsheet_sync_service import GSheetSyncError, sync_cc_emails_from_gsheet


class Command(BaseCommand):
    help = 'Synchronize CC Email Configurations from Google Sheet (daily scheduler service).'

    def add_arguments(self, parser):
        parser.add_argument('--sheet-url', type=str, default=None, help='Google Sheet URL or Spreadsheet ID')
        parser.add_argument('--sheet-name', type=str, default=None, help='Target tab name (default: Distributor)')
        parser.add_argument('--subject', type=str, default='eorder information', help='CC email subject')
        parser.add_argument('--sync-mode', type=str, default='mirror', choices=['mirror', 'append'], help='Sync mode')

    def handle(self, *args, **options):
        try:
            result = sync_cc_emails_from_gsheet(
                sheet_url=options['sheet_url'],
                sheet_name=options['sheet_name'],
                subject=options['subject'],
                sync_mode=options['sync_mode'],
            )
            self.stdout.write(self.style.SUCCESS(result['message']))
            if result.get('errors'):
                for err in result['errors']:
                    self.stderr.write(self.style.WARNING(err))
        except GSheetSyncError as exc:
            raise CommandError(exc.message) from exc

